// Builds frontend/public/nutrition/foods.json (the ingredient nutrition catalog) from the hand-curated
// data/nutrition/foods.tsv and USDA FoodData Central SR Legacy (April 2018, public domain).
// Usage: node tools/build-nutrition.mjs [--portions]
//   --portions  also print, per food, which USDA portion rows were picked for each unit (for curation).
// Node 20+ built-ins only. The USDA zip is downloaded once into data/nutrition/.cache/ (git-ignored).
import { readFile, writeFile, mkdir, rename, stat } from 'node:fs/promises';
import { inflateRawSync, gzipSync } from 'node:zlib';

const root = new URL('../', import.meta.url);
const ZIP_NAME = 'FoodData_Central_sr_legacy_food_csv_2018-04.zip';
const ZIP_URL = `https://fdc.nal.usda.gov/fdc-datasets/${ZIP_NAME}`;
const cacheDir = new URL('data/nutrition/.cache/', root);
const zipFile = new URL(ZIP_NAME, cacheDir);
const tsvFile = new URL('data/nutrition/foods.tsv', root);
const outDir = new URL('frontend/public/nutrition/', root);
const outFile = new URL('foods.json', outDir);
const showPortions = process.argv.includes('--portions');

// Output nutrient keys, in order, with unit and USDA sources (FDC nutrient id, expected USDA unit, factor).
// The first source with a value wins. Ids are the FDC nutrient ids (nutrient.csv "id"), not nutrient_nbr.
const NUTRIENTS = [
  ['kcal', 'kcal', [[1008, 'KCAL', 1], [1062, 'kJ', 1 / 4.184]]],
  ['protein', 'g', [[1003, 'G', 1]]],
  ['fat', 'g', [[1004, 'G', 1]]],
  ['satFat', 'g', [[1258, 'G', 1]]],
  ['monoFat', 'g', [[1292, 'G', 1]]],
  ['polyFat', 'g', [[1293, 'G', 1]]],
  ['carbs', 'g', [[1005, 'G', 1]]],
  ['sugars', 'g', [[2000, 'G', 1], [1063, 'G', 1]]], // SR Legacy stores total sugars as 2000; 1063 (NLEA) is unused there
  ['fibre', 'g', [[1079, 'G', 1]]],
  ['salt', 'g', [[1093, 'MG', 2.5 / 1000]]], // sodium mg × 2.5 / 1000
  ['chol', 'mg', [[1253, 'MG', 1]]],
  ['b12', 'µg', [[1178, 'UG', 1]]],
  ['iron', 'mg', [[1089, 'MG', 1]]],
  ['vitA', 'µg', [[1106, 'UG', 1]]], // RAE
  ['vitD', 'µg', [[1114, 'UG', 1]]], // D2 + D3
  ['vitE', 'mg', [[1109, 'MG', 1]]], // alpha-tocopherol
  ['vitK', 'µg', [[1185, 'UG', 1]]], // phylloquinone
  ['vitC', 'mg', [[1162, 'MG', 1]]],
  ['b1', 'mg', [[1165, 'MG', 1]]],
  ['b2', 'mg', [[1166, 'MG', 1]]],
  ['b3', 'mg', [[1167, 'MG', 1]]],
  ['b6', 'mg', [[1175, 'MG', 1]]],
  ['folate', 'µg', [[1190, 'UG', 1], [1177, 'UG', 1]]], // DFE, else total folate
  ['calcium', 'mg', [[1087, 'MG', 1]]],
  ['magnesium', 'mg', [[1090, 'MG', 1]]],
  ['zinc', 'mg', [[1095, 'MG', 1]]],
  ['potassium', 'mg', [[1092, 'MG', 1]]],
  ['phosphorus', 'mg', [[1091, 'MG', 1]]],
  ['selenium', 'µg', [[1103, 'UG', 1]]],
  ['ala', 'g', [[1404, 'G', 1], [1270, 'G', 1]]], // 18:3 n-3 ALA, else 18:3 undifferentiated
  ['epa', 'g', [[1278, 'G', 1]]], // 20:5 n-3
  ['dha', 'g', [[1272, 'G', 1]]], // 22:6 n-3
  ['la', 'g', [[1316, 'G', 1], [1269, 'G', 1]]], // 18:2 n-6 c,c, else 18:2 undifferentiated
];

// Typical weights where USDA has no suitable portion row (or a misleading one). Grams per one unit;
// null removes a unit picked from USDA. Sources: typical retail sizes in Austria/Germany and common
// kitchen references (e.g. garlic clove ≈ 3–5 g, bay leaf ≈ 0.2 g, lemon ≈ 100 g, canned tin ≈ 400 g).
const PORTION_OVERRIDES = {};

const DIET_ORDER = 'VEGgLHh';
const UNIT_KEYS = ['piece', 'clove', 'slice', 'can', 'bunch', 'stalk', 'leaf', 'sprig', 'cup', 'tbsp', 'tsp'];
const ML_PER_CUP = 236.6;

const fail = (msg) => {
  console.error(`\nbuild-nutrition: ${msg}`);
  process.exit(1);
};

// ---------- download + zip ----------

async function ensureZip() {
  try {
    if ((await stat(zipFile)).size > 0) return;
  } catch {}
  await mkdir(cacheDir, { recursive: true });
  console.log(`Downloading ${ZIP_URL} …`);
  const res = await fetch(ZIP_URL);
  if (!res.ok) fail(`download failed: HTTP ${res.status} ${res.statusText}`);
  const part = new URL(`${ZIP_NAME}.part`, cacheDir);
  await writeFile(part, Buffer.from(await res.arrayBuffer()));
  await rename(part, zipFile);
}

function openZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail(`${ZIP_NAME} is not a zip file (delete it from data/nutrition/.cache/ to re-download)`);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) fail('corrupt zip central directory');
    const entry = {
      method: buf.readUInt16LE(p + 10),
      compSize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      offset: buf.readUInt32LE(p + 42),
    };
    const nameLen = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (!name.endsWith('/')) entries.set(name.split('/').pop(), entry);
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return (file) => {
    const e = entries.get(file);
    if (!e) fail(`${file} not found in zip (has: ${[...entries.keys()].join(', ')})`);
    if (e.compSize === 0xffffffff || e.offset === 0xffffffff) fail(`${file}: zip64 entries are not supported`);
    if (buf.readUInt32LE(e.offset) !== 0x04034b50) fail(`${file}: bad local header`);
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const raw = buf.subarray(start, start + e.compSize);
    let data;
    if (e.method === 0) data = raw;
    else if (e.method === 8) data = inflateRawSync(raw);
    else fail(`${file}: unsupported compression method ${e.method}`);
    if (data.length !== e.size) fail(`${file}: size mismatch after inflate`);
    return data.toString('utf8');
  };
}

// ---------- CSV ----------

// RFC 4180 parser (quoted fields may contain commas, doubled quotes and newlines). Calls onRow(record)
// for every data row, with record keyed by the header names.
function parseCsv(text, onRow) {
  let header = null;
  let row = [];
  let field = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endRow = () => {
    row.push(field);
    field = '';
    if (!header) header = row;
    else if (row.length > 1 || row[0] !== '') {
      const rec = {};
      for (let k = 0; k < header.length; k++) rec[header[k]] = row[k] ?? '';
      onRow(rec);
    }
    row = [];
  };
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) endRow();
}

// ---------- foods.tsv ----------

async function readCatalog(usdaFoods) {
  const lines = (await readFile(tsvFile, 'utf8')).replace(/^\uFEFF/, '').split('\n').map((l) => l.replace(/\r$/, ''));
  const HEADER = 'fdcId\ten\tde\tdiet\tsyn';
  if (lines[0] !== HEADER) fail(`foods.tsv: header must be "${HEADER.replace(/\t/g, '<TAB>')}"`);
  const errors = [];
  const rows = [];
  const ids = new Map();
  const names = new Map(); // lowercased en/de/syn -> "line N"
  const claim = (name, lineNo, what) => {
    const key = name.toLocaleLowerCase('de');
    const prev = names.get(key);
    if (prev && prev.line !== lineNo) errors.push(`line ${lineNo}: ${what} "${name}" already used on line ${prev.line} (${prev.what})`);
    else if (!prev) names.set(key, { line: lineNo, what });
  };
  lines.slice(1).forEach((line, idx) => {
    const lineNo = idx + 2;
    if (line.trim() === '') return;
    const cols = line.split('\t');
    if (cols.length < 4 || cols.length > 5) return errors.push(`line ${lineNo}: expected 5 tab-separated columns, got ${cols.length}`);
    const [fdcId, en, de, diet, synCol = ''] = cols;
    for (const [label, v] of [['fdcId', fdcId], ['en', en], ['de', de], ['diet', diet], ['syn', synCol]]) {
      if (v !== v.trim()) errors.push(`line ${lineNo}: ${label} has leading/trailing spaces`);
    }
    if (!/^\d+$/.test(fdcId)) return errors.push(`line ${lineNo}: bad fdcId "${fdcId}"`);
    const usda = usdaFoods.get(fdcId);
    if (!usda) errors.push(`line ${lineNo}: unknown fdcId ${fdcId} (not in SR Legacy food.csv)`);
    else if (usda.data_type !== 'sr_legacy_food') errors.push(`line ${lineNo}: fdcId ${fdcId} is ${usda.data_type}, not sr_legacy_food`);
    if (ids.has(fdcId)) errors.push(`line ${lineNo}: duplicate fdcId ${fdcId} (also line ${ids.get(fdcId)})`);
    ids.set(fdcId, lineNo);
    if (!en) errors.push(`line ${lineNo}: empty en`);
    if (!de) errors.push(`line ${lineNo}: empty de`);
    if (!/^[VEGgLHh]*$/.test(diet)) errors.push(`line ${lineNo}: bad diet letters "${diet}" (allowed: ${DIET_ORDER})`);
    else {
      if (new Set(diet).size !== diet.length) errors.push(`line ${lineNo}: repeated diet letter in "${diet}"`);
      if (diet.includes('G') && diet.includes('g')) errors.push(`line ${lineNo}: diet has both G and g`);
      if (diet.includes('H') && diet.includes('h')) errors.push(`line ${lineNo}: diet has both H and h`);
      if (diet.includes('V') && !diet.includes('E')) errors.push(`line ${lineNo}: vegan (V) food must also be vegetarian (E)`);
    }
    const syn = synCol.split('|').map((s) => s.trim()).filter(Boolean);
    claim(en, lineNo, 'en');
    if (de.toLocaleLowerCase('de') !== en.toLocaleLowerCase('de')) claim(de, lineNo, 'de');
    const seen = new Set([en.toLocaleLowerCase('de'), de.toLocaleLowerCase('de')]);
    for (const s of syn) {
      const key = s.toLocaleLowerCase('de');
      if (seen.has(key)) errors.push(`line ${lineNo}: synonym "${s}" repeats a name or synonym of the same food`);
      seen.add(key);
      claim(s, lineNo, 'syn');
    }
    const d = [...DIET_ORDER].filter((ch) => diet.includes(ch)).join('');
    rows.push({ fdcId, en, de, d, syn, lineNo });
  });
  if (errors.length) fail(`foods.tsv has ${errors.length} error(s):\n  ${errors.join('\n  ')}`);
  return rows;
}

// ---------- portions ----------

const SIZE_NOUNS =
  /^(whole|fruit|egg|unit|item|each|breast|thigh|drumstick|wing|leg|fillet|filet|chop|link|frankfurter|sausage|ear|head|pepper|potato|tomato|onion|banana|root|bulb|pod|melon|plum|apricot|olive|shrimp|avocado|lemon|lime|orange|apple|peach|pear|nectarine|kiwi|kiwifruit|fig|date|carrot|cucumber|zucchini|squash|eggplant|artichoke|tortilla|pita|bagel|roll|muffin|croissant|scallop|oyster|clam|mango|papaya|pomegranate|persimmon|tangerine|grapefruit|clementine|quince|guava|cherimoya|plantain|parsnip|turnip|beet|radish|leek|shallot|chili|jalapeno|kohlrabi|fennel|steak|patty|cake|biscuit|naan|pocket|crust|sheet|piece|block)\b/;

// Classifies a USDA portion modifier ("cup, chopped", "medium (2-1/2" dia)", "clove", …) into one of our
// unit keys with a preference rank (lower = more typical). Returns null for portions we do not use.
function classifyPortion(modifier) {
  const m = modifier.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!m) return null;
  const first = m.split(/[\s,(]+/)[0];
  const plain = (re) => re.test(m.replace(/\s*\(.*\)\s*$/, ''));
  const sized = (base) => (/\bmedium\b/.test(m) ? 0 : plain(base) ? 1 : /\b(small|large|thin|thick)\b/.test(m) ? 3 : 2);
  if (/^(tbsp|tablespoons?|tbs)$/.test(first)) return { key: 'tbsp', rank: plain(/^(tbsp|tablespoons?)$/) ? 0 : /chopped|minced/.test(m) ? 1 : 2 };
  if (/^(tsp|teaspoons?)$/.test(first)) return { key: 'tsp', rank: plain(/^(tsp|teaspoons?)$/) ? 0 : /chopped|minced/.test(m) ? 1 : 2 };
  if (/^cups?$/.test(first)) {
    let rank = 6;
    if (plain(/^cups?$/)) rank = 0;
    else if (/chopped/.test(m)) rank = 1;
    else if (/diced|cubed|pieces/.test(m)) rank = 2;
    else if (/sliced|slices/.test(m)) rank = 3;
    else if (/shredded|grated/.test(m)) rank = 4;
    else if (/whole|halves|kernels|cooked|dry|raw/.test(m)) rank = 5;
    return { key: 'cup', rank };
  }
  if (/^cloves?$/.test(first)) return { key: 'clove', rank: sized(/^cloves?$/) };
  if (/^slices?$/.test(first)) return { key: 'slice', rank: sized(/^slices?$/) };
  if (/^cans?$/.test(first)) return { key: 'can', rank: plain(/^cans?$/) ? 0 : 1 };
  if (/^bunch(es)?$/.test(first)) return { key: 'bunch', rank: sized(/^bunch(es)?$/) };
  if (/^stalks?$/.test(first)) return { key: 'stalk', rank: sized(/^stalks?$/) };
  if (/^(leaf|leaves)$/.test(first)) return { key: 'leaf', rank: sized(/^(leaf|leaves)$/) };
  if (/^sprigs?$/.test(first)) return { key: 'sprig', rank: sized(/^sprigs?$/) };
  // piece: one medium / whole item
  if (/\b(oz|lb|serving|nlea|package|container|cup|tbsp|tsp|yield|refuse|small|mini|half|halves|quart|pint|fl|bag|box|jar|bottle|cubic|inch|portion|order|recipe|scoop|packet|envelope)\b/.test(m)) return null;
  if (/\bmedium\b/.test(m)) return { key: 'piece', rank: 0 };
  if (/\bjumbo\b|\bextra large\b/.test(m)) return { key: 'piece', rank: 4 };
  if (/\blarge\b/.test(m)) return { key: 'piece', rank: 3 };
  if (SIZE_NOUNS.test(m)) return { key: 'piece', rank: /^(whole|fruit|egg|unit|item|each)\b/.test(m) ? 1 : 2 };
  return null;
}

const roundGrams = (g) => (g >= 100 ? Math.round(g) : g >= 10 ? Math.round(g * 10) / 10 : Number(g.toPrecision(2)));
const sig3 = (x) => (x === 0 ? 0 : Number(x.toPrecision(3)));

// ---------- main ----------

await ensureZip();
const read = openZip(await readFile(zipFile));

const usdaFoods = new Map();
parseCsv(read('food.csv'), (r) => usdaFoods.set(r.fdc_id, r));

// Verify the nutrient ids and units against nutrient.csv of this download.
const nutrientInfo = new Map();
parseCsv(read('nutrient.csv'), (r) => nutrientInfo.set(Number(r.id), r));
for (const [key, , sources] of NUTRIENTS) {
  for (const [id, unit] of sources) {
    const info = nutrientInfo.get(id);
    if (!info) fail(`nutrient id ${id} (${key}) not found in nutrient.csv`);
    if (info.unit_name !== unit) fail(`nutrient id ${id} (${key}, ${info.name}) has unit ${info.unit_name}, expected ${unit}`);
  }
}

const catalog = await readCatalog(usdaFoods);
const wanted = new Set(catalog.map((f) => f.fdcId));
const neededIds = new Set(NUTRIENTS.flatMap(([, , s]) => s.map(([id]) => id)));

const values = new Map(); // fdcId -> Map(nutrientId -> amount)
parseCsv(read('food_nutrient.csv'), (r) => {
  if (!wanted.has(r.fdc_id)) return;
  const nid = Number(r.nutrient_id);
  if (!neededIds.has(nid) || r.amount === '') return;
  if (!values.has(r.fdc_id)) values.set(r.fdc_id, new Map());
  values.get(r.fdc_id).set(nid, Number(r.amount));
});

const portions = new Map(); // fdcId -> [{key, rank, grams, modifier, seq}]
parseCsv(read('food_portion.csv'), (r) => {
  if (!wanted.has(r.fdc_id)) return;
  const amount = Number(r.amount);
  const grams = Number(r.gram_weight);
  if (!(amount > 0) || !(grams > 0)) return;
  const text = [r.modifier, r.portion_description].filter(Boolean).join(' ');
  const c = classifyPortion(text);
  if (!c) return;
  if (!portions.has(r.fdc_id)) portions.set(r.fdc_id, []);
  portions.get(r.fdc_id).push({ ...c, grams: grams / amount, modifier: `${r.amount} × ${text}`, seq: Number(r.seq_num) || 0 });
});

const keys = NUTRIENTS.map(([k]) => k);
const units = Object.fromEntries(NUTRIENTS.map(([k, u]) => [k, u]));
const coverage = Object.fromEntries(keys.map((k) => [k, 0]));
const missingCore = [];
const portionLog = [];

const foods = catalog.map(({ fdcId, en, de, d, syn }) => {
  const v = values.get(fdcId) ?? new Map();
  const n = NUTRIENTS.map(([key, , sources]) => {
    for (const [id, , factor] of sources) {
      if (v.has(id)) {
        coverage[key]++;
        return sig3(v.get(id) * factor);
      }
    }
    return null;
  });
  const core = ['kcal', 'protein', 'fat', 'carbs'].filter((k) => n[keys.indexOf(k)] === null);
  if (core.length) missingCore.push(`${en} (${fdcId}): ${core.join(', ')}`);

  const u = {};
  const picked = {};
  for (const p of portions.get(fdcId) ?? []) {
    const cur = picked[p.key];
    if (!cur || p.rank < cur.rank || (p.rank === cur.rank && p.seq < cur.seq)) picked[p.key] = p;
  }
  const override = PORTION_OVERRIDES[fdcId] ?? {};
  for (const key of UNIT_KEYS) {
    if (key in override) {
      if (override[key] !== null) u[key] = override[key];
    } else if (picked[key]) u[key] = roundGrams(picked[key].grams);
  }
  if (showPortions) {
    const parts = UNIT_KEYS.filter((k) => k in u).map((k) => `${k}=${u[k]}${k in override ? ' [override]' : ` ← ${picked[k].modifier}`}`);
    portionLog.push(`${fdcId} ${en}: ${parts.join(' | ') || '—'}`);
  }

  const food = { id: `u${fdcId}`, en, de };
  if (syn.length) food.syn = syn;
  food.d = d;
  const group = Number(usdaFoods.get(fdcId)?.food_category_id);
  if (group) food.g = group; // USDA food category (food_category.csv id): grouping in the pantry picker, grocery aisles
  food.n = n;
  if (Object.keys(u).length) food.u = u;
  if (u.cup) food.gml = Math.round((u.cup / ML_PER_CUP) * 100) / 100;
  return food;
});

const json = JSON.stringify({
  version: 1,
  source: 'USDA FoodData Central, SR Legacy (April 2018), public domain',
  keys,
  units,
  foods,
});
await mkdir(outDir, { recursive: true });
await writeFile(outFile, json);

if (showPortions) console.log(portionLog.join('\n') + '\n');
const raw = Buffer.byteLength(json);
const gz = gzipSync(json, { level: 9 }).length;
console.log(`foods.json: ${foods.length} foods · ${(raw / 1024).toFixed(1)} KB raw · ${(gz / 1024).toFixed(1)} KB gzipped`);
console.log('Foods with a value per nutrient:');
console.log('  ' + keys.map((k) => `${k} ${coverage[k]}`).join(' · '));
const withUnits = foods.filter((f) => f.u).length;
console.log(`Foods with unit weights: ${withUnits} · with gml: ${foods.filter((f) => f.gml).length}`);
if (missingCore.length) console.log(`Missing kcal/protein/fat/carbs (${missingCore.length}):\n  ${missingCore.join('\n  ')}`);
