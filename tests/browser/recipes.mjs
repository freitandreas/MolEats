// Browser check of Phase 5 (recipes, nutrition, own foods, variations) and the avatar maker against a mocked Apps Script API.
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-recipes`;
rmSync(profileDir, { recursive: true, force: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/snap/bin/chromium',
  headless: true,
  userDataDir: profileDir,
  args: ['--no-first-run', '--disable-gpu', '--lang=en-GB'],
});
const snapshot = JSON.parse(readFileSync(`${ROOT}/public/snapshot.json`, 'utf8'));
const catalog = JSON.parse(readFileSync(`${ROOT}/public/nutrition/foods.json`, 'utf8'));
const png = readFileSync(`${ROOT}/public/icon-192.png`);
const TOKEN = `s${'1'.repeat(15)}.${'ab'.repeat(32)}.${'Q'.repeat(22)}`;

/** Catalog id of the first food whose English name is exactly / starts with this. */
const fid = (name) => (catalog.foods.find((f) => f.en === name) ?? catalog.foods.find((f) => f.en.startsWith(name)))?.id;
const EGG = fid('Egg');
const SPINACH = fid('Spinach');
const OIL = fid('Olive oil');
const SALT = fid('Salt');
const CARROT = fid('Carrot');

const tables = JSON.parse(JSON.stringify(snapshot.tables));
for (const t of ['Users', 'Ratings', 'Comments', 'Photos', 'History', 'Recipes', 'RecipeVersions', 'CustomFoods']) tables[t] ??= [];
tables.Users.push({ id: 'u1', rev: 1, name: 'Ann Berg', role: 'member' }, { id: 'u2', rev: 1, name: 'Bob Kim', role: 'member' });
const BOB = 'spinach-omelette-b0b001';
const v1 = {
  servings: 2,
  prepMin: 5,
  cookMin: 10,
  groups: [
    {
      items: [
        { name: { de: 'Eier', en: 'Eggs' }, amount: 4, food: EGG, wiki: 'Egg as food' },
        { name: { de: 'Spinat', en: 'Spinach' }, amount: 100, unit: 'g', food: SPINACH, wiki: 'Spinach' },
        { name: { de: 'Salz', en: 'Salt' }, food: SALT },
      ],
    },
  ],
  steps: [{ en: 'Whisk the eggs.' }, { en: 'Wilt the spinach.' }, { en: 'Cook the omelette.' }],
};
const v2 = JSON.parse(JSON.stringify(v1));
v2.groups[0].items[1].amount = 150;
v2.groups[0].items.splice(2, 0, { name: { de: 'Olivenöl', en: 'Olive oil' }, amount: 1, unit: 'tbsp', food: OIL });
v2.steps[2] = { en: 'Cook the omelette on low heat.' };
tables.Recipes.push({ id: BOB, rev: 2, title: { de: 'Spinat-Omelett', en: 'Spinach omelette' }, description: { en: 'Green and quick.' }, lang: 'en', course: 'breakfast', diet: { vegetarian: 'yes', gluten_free: 'yes', lactose_free: 'yes' }, servings: 2, prepMin: 5, cookMin: 10, version: 2, createdAt: '2026-12-01T10:00:00Z', createdBy: 'u2', updatedAt: '2026-12-03T10:00:00Z' });
tables.RecipeVersions.push(
  { id: 'vbob1', rev: 1, recipeId: BOB, version: 1, data: v1, createdAt: '2026-12-01T10:00:00Z', createdBy: 'u2' },
  { id: 'vbob2', rev: 2, recipeId: BOB, version: 2, data: v2, changeNote: { en: 'more spinach' }, createdAt: '2026-12-03T10:00:00Z', createdBy: 'u2' },
);
let rev = Math.max(snapshot.rev || 1, 2);
const state = { me: null, calls: [], conflictOnce: false, pending: [] };
const ok = (data) => ({ ok: true, v: 1, data });
const fail = (code, data) => ({ ok: false, v: 1, error: { code, message: code, data } });
const now = () => new Date().toISOString();
const find = (t, id) => tables[t].find((r) => r.id === id && !r.deleted);
const put = (t, row) => {
  const i = tables[t].findIndex((r) => r.id === row.id);
  if (i >= 0) tables[t][i] = row;
  else tables[t].push(row);
  return row;
};
const written = (w, extra = {}) => ok({ rev: ++rev, epoch: 'e1', tables: w, ...extra });
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// like the server: plain texts are stored in the writer's language, empty values are left out
const lt = (v, lang) => (typeof v === 'string' ? { [lang]: v } : v);
const langData = (d, lang) => ({
  ...d,
  groups: d.groups.map((g) => ({ ...(g.title ? { title: lt(g.title, lang) } : {}), items: g.items.map((i) => ({ ...i, name: lt(i.name, lang), ...(i.note ? { note: lt(i.note, lang) } : {}) })) })),
  steps: d.steps.map((s) => lt(s, lang)),
});
const fields = (r, lang) => {
  const out = {};
  for (const [k, v] of Object.entries(r)) {
    if (v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    out[k] = k === 'title' || k === 'description' ? lt(v, lang) : v;
  }
  return out;
};

function api(action, args, token) {
  state.calls.push({ action, args, token: !!token });
  if (action !== 'sync' && !action.startsWith('auth.') && !token) return fail('unauthorized');
  switch (action) {
    case 'sync': {
      const base = args.since ? { rev, epoch: 'e1', upToDate: true } : { rev, epoch: 'e1', reset: true, tables };
      return ok(token && state.me ? { ...base, me: state.me } : base);
    }
    case 'auth.request':
      return ok({ status: 'sent' });
    case 'auth.verifyCode':
      state.me = { id: 'u1', rev: 5, email: 'ann@x.com', name: 'Ann Berg', role: 'member', status: 'active', lang: 'en', avatarPhotoId: '', avatar: null, saved: [] };
      return ok({ token: TOKEN, me: state.me });
    case 'rating.set': {
      const row = { id: 'r' + args.clientId.slice(0, 16), rev: rev + 1, targetType: args.targetType, targetId: args.targetId, userId: 'u1', overall: args.overall, createdAt: now(), updatedAt: now(), createdBy: 'u1' };
      if (Object.keys(args.details || {}).length) row.details = args.details;
      return written({ Ratings: [put('Ratings', row)] });
    }
    case 'recipe.create': {
      const t = now();
      const title = typeof args.recipe.title === 'string' ? args.recipe.title : args.recipe.title.en || args.recipe.title.de;
      const id = slug(title).slice(0, 30) + '-' + args.clientId.slice(0, 6);
      const d = args.data;
      const r = { ...fields(args.recipe, args.lang), id, rev: rev + 1, lang: args.lang, servings: d.servings, prepMin: d.prepMin, cookMin: d.cookMin, version: 1, createdAt: t, createdBy: 'u1', updatedAt: t };
      const w = { RecipeVersions: [put('RecipeVersions', { id: 'v' + args.clientId.slice(0, 16), rev: rev + 1, recipeId: id, version: 1, data: langData(d, args.lang), createdAt: t, createdBy: 'u1' })] };
      if (args.variation) {
        Object.assign(r, { parentId: args.variation.parentId, parentVersion: args.variation.parentVersion });
        const c = { id: 'c' + args.clientId.slice(0, 16), rev: rev + 1, targetType: 'recipe', targetId: args.variation.parentId, kind: 'variation', data: { recipeId: id, version: args.variation.parentVersion }, createdAt: t, updatedAt: t, createdBy: 'u1' };
        if (args.variation.note) c.text = args.variation.note;
        w.Comments = [put('Comments', c)];
      }
      w.Recipes = [put('Recipes', r)];
      return written(w, { id });
    }
    case 'recipe.update': {
      const cur = find('Recipes', args.id);
      if (state.conflictOnce) {
        // the author saved on another device meanwhile
        state.conflictOnce = false;
        const latest = tables.RecipeVersions.find((v) => v.recipeId === cur.id && v.version === cur.version);
        cur.version += 1;
        state.pending.push(put('RecipeVersions', { ...latest, id: 'vother', version: cur.version, changeNote: { en: 'from my phone' } }));
        return fail('conflict', { version: cur.version });
      }
      if (args.baseVersion !== cur.version) return fail('conflict', { version: cur.version });
      const t = now();
      const next = { ...cur, ...fields(args.recipe, args.lang), rev: rev + 1, version: cur.version + 1, updatedAt: t };
      for (const [k, v] of Object.entries(args.recipe)) if (v === null || v === '' || (Array.isArray(v) && !v.length)) delete next[k];
      const ver = { id: 'v' + args.clientId.slice(0, 16), rev: rev + 1, recipeId: cur.id, version: next.version, data: langData(args.data, args.lang), createdAt: t, createdBy: 'u1' };
      if (args.changeNote) ver.changeNote = lt(args.changeNote, args.lang);
      const other = state.pending.splice(0);
      return written({ Recipes: [put('Recipes', next)], RecipeVersions: [...other, put('RecipeVersions', ver)] }, { id: cur.id });
    }
    case 'recipe.delete': {
      const w = { Recipes: [put('Recipes', { id: args.id, rev: rev + 1, deleted: true })] };
      w.Comments = tables.Comments.filter((c) => !c.deleted && c.kind === 'variation' && c.data?.recipeId === args.id).map((c) => put('Comments', { id: c.id, rev: rev + 1, deleted: true }));
      return written(w);
    }
    case 'food.create': {
      const id = 'f' + args.clientId.slice(0, 16);
      const f = args.food;
      return written({ CustomFoods: [put('CustomFoods', { ...f, name: lt(f.name, args.lang), id, rev: rev + 1, createdAt: now(), createdBy: 'u1' })] }, { id });
    }
    case 'profile.update': {
      state.me = { ...state.me, ...('avatar' in args ? { avatar: args.avatar } : {}) };
      return ok({ me: state.me });
    }
    default:
      return fail('unknown_action');
  }
}

function wikipedia(url) {
  const p = new URL(url).searchParams;
  const pages = (p.get('titles') || '').split('|').map((title) => {
    const file = encodeURIComponent(title.replace(/ /g, '_'));
    return title === 'Nothing here' ? { title, missing: true } : { title, thumbnail: { source: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}.jpg/${p.get('pithumbsize') || 120}px-${file}.jpg` } };
  });
  return { batchcomplete: true, query: { pages } };
}

const logs = [];
async function newPage(viewport) {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => { localStorage.setItem('moleats.privacyNotice', '1'); localStorage.setItem('moleats.tour', 'declined'); }); // banner: see kitchen.mjs, tour: tour.mjs
  await page.setViewport(viewport);
  await page.setRequestInterception(true);
  page.on('dialog', (d) => void d.accept());
  page.on('request', (req) => {
    const url = req.url();
    const json = (body) => req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
    if (url.startsWith('https://script.google.com/')) {
      const body = JSON.parse(req.postData() || '{}');
      return json(api(body.action, body.args || {}, body.token));
    }
    if (/^https:\/\/(en|de)\.wikipedia\.org\/w\/api\.php/.test(url)) return json(wikipedia(url));
    if (url.startsWith('https://upload.wikimedia.org/') || url.startsWith('https://tile.openstreetmap.org/') || url.startsWith('https://lh3.googleusercontent.com/')) {
      return req.respond({ status: 200, contentType: 'image/png', body: png });
    }
    return req.continue();
  });
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  return page;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page, sel) => page.$eval(sel, (el) => el.textContent.trim()).catch(() => null);
const texts = (page, sel) => page.$$eval(sel, (els) => els.map((el) => el.textContent.trim().replace(/\s+/g, ' ')));
const values = (page, sel) => page.$$eval(sel, (els) => els.map((el) => el.value));
let failures = 0;
const check = (cond, msg) => {
  if (!cond) failures++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} - ${msg}`);
};
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const last = (action) => [...state.calls].reverse().find((c) => c.action === action);
const clickText = (page, sel, t) =>
  page.$$eval(sel, (els, t) => {
    const el = els.find((e) => e.textContent.trim() === t || e.textContent.trim().startsWith(t));
    if (!el) return false;
    el.click();
    return true;
  }, t);
const fill = (page, sel, value, ev = 'input') =>
  page.$eval(sel, (el, v, ev) => {
    el.value = v;
    el.dispatchEvent(new Event(ev, { bubbles: true }));
  }, value, ev);
/** Fills the n-th element matching sel. */
const fillNth = (page, sel, n, value, ev = 'input') =>
  page.$$eval(sel, (els, n, v, ev) => {
    const el = n < 0 ? els[els.length + n] : els[n];
    el.value = v;
    el.dispatchEvent(new Event(ev, { bubbles: true }));
  }, n, value, ev);
const hash = (page) => page.evaluate(() => location.hash);

check(!!(EGG && SPINACH && OIL && SALT && CARROT), `catalog has the test foods (${catalog.foods.length} foods)`);

const phone = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await browser.defaultBrowserContext().overridePermissions(new URL(BASE).origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.viewswitch');

// 1. visitor: the Recipes tab and list
check((await texts(phone, '.viewswitch a')).join('|') === 'Map|List|Recipes', 'phone switch has a Recipes tab');
await clickText(phone, '.viewswitch a', 'Recipes');
await phone.waitForSelector('.recipe-card');
check((await hash(phone)) === '#/recipes', 'recipes route');
check(!(await phone.$('.topbar button[aria-label="Open filters"]')), 'no place filter button on recipes');
check((await phone.$eval('.searchbox input', (el) => el.placeholder)) === 'Search recipes, ingredients, cuisines…', 'search placeholder for recipes');
check((await text(phone, '.recipe-card .card-title')) === 'Spinach omelette', 'recipe card');
check(((await text(phone, '.recipe-card .card-meta')) || '').includes('15 min') && ((await text(phone, '.recipe-card .card-meta')) || '').includes('by Bob Kim'), `card meta (${await text(phone, '.recipe-card .card-meta')})`);
check((await texts(phone, '.recipe-card .diet-mark')).join(' ') === 'V GF LF', 'diet marks');
await fill(phone, '.searchbox input', 'spinat');
await sleep(100);
check((await phone.$$('.recipe-card')).length === 1, 'search finds the German name');
await fill(phone, '.searchbox input', 'pizza');
await sleep(100);
check((await phone.$$('.recipe-card')).length === 0 && ((await text(phone, '.recipe-list-page .empty')) || '').startsWith('No recipe matches'), 'search without hits');
await fill(phone, '.searchbox input', '');
await sleep(100);
await clickText(phone, '.recipe-filters .chip', 'Vegan');
await sleep(100);
check((await phone.$$('.recipe-card')).length === 0, 'vegan filter excludes the omelette');
await clickText(phone, '.recipe-filters .link-btn', 'Reset');
await sleep(100);
await phone.screenshot({ path: `${OUT}/r1-list.png` });

// 2. the recipe page
await phone.click('.recipe-card');
await phone.waitForSelector('.recipe-page .recipe-ingredients');
check((await hash(phone)) === `#/recipe/${BOB}`, 'recipe route');
check((await text(phone, '.recipe-page h1')) === 'Spinach omelette', 'title');
const ing = (await texts(phone, '.recipe-ingredients li')).join('|');
check((await texts(phone, '.recipe-ingredients .amount')).join('|') === '4|150 g|1 tbsp|' && (await texts(phone, '.recipe-ingredients .what')).join('|') === 'Eggs|Spinach|Olive oil|Salt', `ingredients (${ing})`);
await clickText(phone, '.stepper button', '+');
await sleep(50);
check((await text(phone, '.stepper span')) === '3 servings', 'servings stepper');
check((await texts(phone, '.recipe-ingredients .amount')).join('|') === '6|225 g|1½ tbsp|', `amounts scale (${(await texts(phone, '.recipe-ingredients .amount')).join('|')})`);
check((await texts(phone, '.steps li')).length === 3, 'three steps');
await phone.waitForSelector('.nutrition-table', { timeout: 8000 }).catch(() => {});
const kcalRow = await text(phone, '.nutrition-table tbody tr');
check(!!kcalRow && /^Energy/.test(kcalRow) && /kcal/.test(kcalRow), `nutrition table (${kcalRow})`);
check((await texts(phone, '.nutrition-table th[scope=row]')).some((s) => s === 'Vitamin B12') && (await texts(phone, '.nutrition-table th[scope=row]')).some((s) => s === 'Iron'), 'B12 and iron among the main values');
await clickText(phone, '.nutrition .link-btn', 'Show vitamins');
await sleep(50);
check((await texts(phone, '.nutrition-table .group-head')).join('|') === 'Vitamins|Minerals|Fatty acids', 'more nutrients on demand');
check(((await text(phone, '.detail-foot .versions summary')) || '') === '2 versions', 'versions listed');
await phone.click('.detail-foot .versions summary');
const v2line = (await texts(phone, '.versions li'))[0] || '';
check(v2line.includes('“more spinach”') && v2line.includes('Spinach 100 g → 150 g') && v2line.includes('+ 1 tbsp Olive oil') && v2line.includes('step 3 changed'), `version changes (${v2line})`);
check((await overflowX(phone)) <= 0, 'no sideways scrolling on the recipe page');
await phone.screenshot({ path: `${OUT}/r2-recipe.png`, fullPage: true });

// 3. an older version
await phone.goto(BASE + `#/recipe/${BOB}/v/1`, { waitUntil: 'networkidle2' });
await phone.waitForSelector('.version-banner');
check(((await text(phone, '.version-banner')) || '').startsWith('You are looking at version 1 of 2.'), 'old version banner');
check((await texts(phone, '.recipe-ingredients .amount'))[1] === '100 g', 'old amounts shown');

// 4. "My version" asks a visitor to sign in
await phone.goto(BASE + `#/recipe/${BOB}`, { waitUntil: 'networkidle2' });
await phone.waitForSelector('.action-bar');
check((await texts(phone, '.action-bar .action span')).join('|') === 'Rate|Comment|Photo|Save|My version', `actions for others (${(await texts(phone, '.action-bar .action span')).join('|')})`);
await clickText(phone, '.action', 'My version');
await phone.waitForSelector('dialog[open] input[type=email]');
check((await text(phone, 'dialog[open] .muted')) === 'Sign in to make your own version of this recipe.', 'sign-in reason');
await phone.type('dialog[open] input[type=email]', 'ann@x.com');
await phone.click('dialog[open] button[type=submit]');
await phone.waitForSelector('dialog[open] .code-input');
await phone.type('dialog[open] .code-input', '123456');
await sleep(800);
check(!(await texts(phone, '.action-bar .action span')).includes('Edit'), 'no Edit for a recipe of someone else');

// 5. rate with taste and ease
await clickText(phone, '.action', 'Rate');
await phone.waitForSelector('dialog[open] .rating-form');
await phone.click('dialog[open] .rating-main .star-input button:nth-child(4)');
await clickText(phone, 'dialog[open] .link-btn', 'Rate in more detail');
await sleep(50);
check((await texts(phone, 'dialog[open] .rating-row > span')).join('|') === 'Overall|Taste|Easy to make', 'recipe rating details');
await phone.$$eval('dialog[open] .rating-row', (rows) => rows[1].querySelector('.star-input button:nth-child(5)').click());
await clickText(phone, 'dialog[open] .btn-primary', 'Save');
await sleep(500);
const rs = last('rating.set');
check(rs && rs.args.targetType === 'recipe' && rs.args.targetId === BOB && rs.args.overall === 4 && rs.args.details.taste === 5 && !rs.args.diets, `rating.set (${JSON.stringify(rs?.args)})`);

// 6. my version of the omelette
await clickText(phone, '.action', 'My version');
await phone.waitForSelector('.recipe-editor .ing-row');
check((await hash(phone)) === `#/recipe/${BOB}/vary`, 'vary route');
check((await phone.$eval('.recipe-editor .field input', (el) => el.value)) === 'Spinach omelette', 'starts from the original');
await phone.waitForFunction(() => document.querySelectorAll('.food-chip:not(.is-missing)').length === 4, { timeout: 8000 }).catch(() => {});
check((await phone.$$('.food-chip:not(.is-missing)')).length === 4, 'stored foods shown');
await fill(phone, '.recipe-editor .field input', 'Spicy spinach omelette');
await fillNth(phone, '.ing-amount', 1, '200');
await clickText(phone, '.ing-group .btn', 'Ingredient');
await fillNth(phone, '.ing-amount', -1, '1');
await fillNth(phone, '.ing-name', -1, 'red chili pepper');
await sleep(300);
const chips = await texts(phone, '.food-chip');
check(/^Chili pepper/.test(chips[chips.length - 1]), `new ingredient matched by name (${chips[chips.length - 1]})`);
await fill(phone, '.recipe-editor input[placeholder^="Shown with the original"]', 'with chili');
check((await overflowX(phone)) <= 0, 'no sideways scrolling in the editor');
await phone.screenshot({ path: `${OUT}/r3-vary.png`, fullPage: true });
await clickText(phone, '.sticky-actions .btn-primary', 'Save my version');
await phone.waitForFunction((b) => location.hash.startsWith('#/recipe/spicy-spinach-omelette-'), { timeout: 5000 }, BOB).catch(() => {});
const vc = last('recipe.create');
const vItems = vc?.args.data.groups[0].items ?? [];
check(vc && vc.args.variation.parentId === BOB && vc.args.variation.parentVersion === 2 && vc.args.variation.note === 'with chili', `variation sent (${JSON.stringify(vc?.args.variation)})`);
check(vc.args.recipe.title === 'Spicy spinach omelette' && vItems[0].name.de === 'Eier' && vItems[1].amount === 200 && vItems[4].name === 'red chili pepper' && /^u\d+$/.test(vItems[4].food), 'edited and kept texts, food ids sent');
check(vc.args.recipe.diet?.vegetarian === 'yes' && !vc.args.recipe.sourceUrl, `diet kept, no source (${JSON.stringify(vc.args.recipe.diet)})`);
await phone.waitForSelector('.based-on');
check(((await text(phone, '.based-on')) || '') === 'Based on Spinach omelette by Bob Kim', `based on (${await text(phone, '.based-on')})`);
const VARY = (await hash(phone)).replace('#/recipe/', '');

// 7. the original shows the variation
await phone.goto(BASE + `#/recipe/${BOB}`, { waitUntil: 'networkidle2' });
await phone.waitForSelector('.variation-note');
const note = await text(phone, '.variation-note');
check(note.startsWith('Made a variation: Spicy spinach omelette – “with chili”'), `variation comment (${note})`);
check(note.includes('Spinach 150 g → 200 g') && note.includes('+ 1 red chili pepper'), 'variation lists the changes');
check((await texts(phone, '.recipe-page .cards .card-title')).includes('Spicy spinach omelette'), 'variations section');
await phone.$eval('.variation-note', (el) => el.scrollIntoView());
await phone.screenshot({ path: `${OUT}/r4-variation.png` });

// 8. a new recipe with the AI assistant
await phone.goto(BASE + '#/recipes', { waitUntil: 'networkidle2' });
await clickText(phone, '.recipe-list-page .btn', 'Add recipe');
await phone.waitForSelector('.recipe-editor .ai-panel[open]');
await fill(phone, '.ai-panel input[type=url]', 'https://example.org/carrot-soup');
await clickText(phone, '.ai-panel .btn-primary', 'Copy prompt');
await sleep(200);
const clip = await phone.evaluate(() => navigator.clipboard.readText());
check(clip.includes('https://example.org/carrot-soup') && clip.includes('"format": "moleats.recipe.v1"') && clip.includes('in your own words'), 'recipe prompt copied');
check(clip.includes('EVERY ingredient needs one') && !clip.includes('earlier in this conversation'), 'prompt asks for every amount; a web page instead of the chat');
check(!/ann@x\.com|Ann Berg/.test(clip), 'prompt contains nothing about the member');
const answer = '```json\n' + JSON.stringify({
  format: 'moleats.recipe.v1',
  status: 'ok',
  recipe: { title: { de: 'Karotten-Ingwer-Suppe', en: 'Carrot ginger soup' }, description: { de: 'Wärmend.', en: 'Warming.' }, course: 'starter', cuisines: ['austrian'], tags: ['one_pot'], conceptKey: 'Carrot soup', servings: 4, prepMin: 15, cookMin: 25, diet: { vegan: 'yes', vegetarian: 'yes', gluten_free: 'yes', lactose_free: 'yes', halal: 'yes' } },
  groups: [{ title: null, items: [
    { amount: 500, unit: 'g', name: { de: 'Karotten', en: 'Carrots' }, generic: 'carrots, raw', grams: 500, wiki: 'Carrot' },
    { amount: 1, unit: null, name: { de: 'Zwiebel', en: 'Onion' }, generic: 'onion', grams: 110, wiki: 'Onion', estimated: true },
    { amount: 2, unit: 'cloves', name: { de: 'Knoblauch', en: 'Garlic' }, generic: 'garlic', grams: 6 },
    { amount: 20, unit: 'g', name: { de: 'Ingwer', en: 'Ginger' }, generic: 'ginger root, raw', grams: 20 },
    { amount: 2, unit: 'EL', name: { de: 'Olivenöl', en: 'Olive oil' }, generic: 'olive oil', grams: 27 },
    { amount: 1, unit: 'tsp', name: { de: 'Yuzu-Kosho', en: 'Yuzu kosho' }, generic: 'yuzu kosho', grams: 6 },
    { amount: null, unit: null, name: { de: 'Salz', en: 'Salt' }, generic: 'salt' },
  ] }],
  steps: [{ de: 'Gemüse schälen und würfeln.', en: 'Peel and dice the vegetables.' }, { de: 'In Öl anschwitzen, mit Brühe aufgießen, 20 Minuten köcheln.', en: 'Sweat in oil, add the stock, simmer for 20 minutes.' }, { de: 'Pürieren und salzen.', en: 'Blend and season with salt.' }],
}) + '\n```';
await fill(phone, '.answer-box textarea', 'nonsense');
await clickText(phone, '.answer-box .btn-primary', 'Read answer');
await sleep(100);
check(((await text(phone, '.problem-box p')) || '').startsWith('No recipe found'), 'unreadable answer explained');
await fill(phone, '.answer-box textarea', answer);
await clickText(phone, '.answer-box .btn-primary', 'Read answer');
await sleep(300);
check((await phone.$eval('.recipe-editor > .field input', (el) => el.value)) === 'Carrot ginger soup', 'title filled');
check((await values(phone, '.ing-name')).join('|') === 'Carrots|Onion|Garlic|Ginger|Olive oil|Yuzu kosho|Salt', 'ingredients filled');
check((await values(phone, '.ing-unit')).join('|') === 'g||clove|g|tbsp|tsp|', 'units read');
check((await values(phone, '.step-rows textarea')).length === 3, 'steps filled');
check(((await texts(phone, '.import-notices li'))[0] || '').startsWith('the foods linked'), 'asks to check the foods');
const importNotes = await texts(phone, '.import-notices li');
check(importNotes.includes('the amounts the assistant estimated: Onion'), `estimated amounts listed (${importNotes.join(' / ')})`);
check(importNotes.some((x) => x.startsWith('no amount or weight for Salt')), 'missing weight listed');
await phone.waitForFunction(() => document.querySelectorAll('.food-chip').length === 7, { timeout: 8000 }).catch(() => {});
const soupChips = await texts(phone, '.food-chip');
check(soupChips[0] === 'Carrot' && soupChips[1] === 'Onion' && soupChips[5] === 'No nutrition data – choose', `foods matched (${soupChips.join('|')})`);

// 9. own food for the yuzu kosho
await phone.$$eval('.food-chip', (els) => els[5].click());
await phone.waitForSelector('dialog[open] .food-picker');
check((await phone.$eval('dialog[open] .food-picker input', (el) => el.value)) === 'yuzu kosho', 'picker searches the database name');
await clickText(phone, 'dialog[open] .btn', 'Add own food');
await phone.waitForSelector('dialog[open] .food-form');
await fill(phone, 'dialog[open] .food-form .field input', 'Yuzu kosho (jar)');
await phone.$$eval('dialog[open] .food-value input', (els) => {
  const set = (el, v) => ((el.value = v), el.dispatchEvent(new Event('input', { bubbles: true })));
  set(els[0], '7');
  set(els[7], '0,9');
});
await clickText(phone, 'dialog[open] .food-form .chip', 'Vegan');
await phone.screenshot({ path: `${OUT}/r5-food.png` });
await clickText(phone, 'dialog[open] .food-form .btn-primary', 'Save food');
await sleep(400);
const fc = last('food.create');
check(fc && fc.args.food.name === 'Yuzu kosho (jar)' && fc.args.food.nutrients.kcal === 7 && fc.args.food.nutrients.salt === 0.9 && fc.args.food.diet === 'VEL', `food.create (${JSON.stringify(fc?.args.food)})`);
check(!(await phone.$('dialog[open] .food-picker, dialog[open] .food-form')), 'picker closed');
check((await texts(phone, '.food-chip'))[5] === 'Yuzu kosho (jar)', 'own food linked');
await phone.reload({ waitUntil: 'networkidle2' });
await phone.waitForSelector('.recipe-editor .ing-row');
check((await values(phone, '.ing-name')).length === 7 && (await text(phone, '.recipe-editor .notice')).startsWith('Your unsaved draft is back.'), 'draft survives a reload');
check((await phone.$$('.ing-grams input')).length === 1, 'weight field only where the amount doesn’t tell it (salt to taste)');
await fill(phone, '.ing-grams input', '4');
await clickText(phone, '.sticky-actions .btn-primary', 'Add recipe');
await phone.waitForFunction(() => location.hash.startsWith('#/recipe/carrot-ginger-soup-'), { timeout: 5000 }).catch(() => {});
const nc = last('recipe.create');
const items = nc?.args.data.groups[0].items ?? [];
check(nc && nc.args.recipe.title.en === 'Carrot ginger soup' && nc.args.recipe.title.de === 'Karotten-Ingwer-Suppe' && nc.args.recipe.sourceUrl === 'https://example.org/carrot-soup', 'recipe.create with both languages and source');
check(items[0].food === CARROT && items[0].grams === 500 && items[0].wiki === 'Carrot', 'foods, weights and links sent');
check(items[5].food === 'f' + fc.args.clientId.slice(0, 16), `own food id sent (${items[5].food})`);
check(nc.args.recipe.image?.startsWith('https://upload.wikimedia.org/') && nc.args.recipe.image.includes('Carrot_soup'), `dish picture from Wikipedia (${nc.args.recipe.image})`);
check(nc.args.data.steps[0].de === 'Gemüse schälen und würfeln.' && nc.args.data.servings === 4 && nc.args.data.cookMin === 25, 'steps and times');
check(!(await phone.evaluate(() => localStorage.getItem('moleats.recipeDraft.new'))), 'draft cleared');
await phone.waitForSelector('.recipe-page .nutrition-table', { timeout: 8000 }).catch(() => {});
check(!!(await phone.$('.recipe-page .nutrition-table')), 'nutrition for the new recipe');
check(!(await phone.$('.nutrition-coverage')) && items[6].grams === 4 && items[6].amount === undefined, `every ingredient counted, salt by its weight (${await text(phone, '.nutrition-coverage')})`);
const SOUP = (await hash(phone)).replace('#/recipe/', '');
check((await texts(phone, '.action-bar .action span')).includes('Edit'), 'author can edit');

// 10. edit: a conflict with another device, then save as the newest
state.conflictOnce = true;
await clickText(phone, '.action', 'Edit');
await phone.waitForSelector('.recipe-editor .ing-row');
await fillNth(phone, '.ing-amount', 0, '600');
await fill(phone, '.recipe-editor input[placeholder^="e.g. less salt"]', 'more carrots');
await clickText(phone, '.sticky-actions .btn-primary', 'Save');
await phone.waitForSelector('.recipe-editor .form-error .btn-primary', { timeout: 4000 }).catch(() => {});
check(((await text(phone, '.recipe-editor .form-error p')) || '').includes('(now version 2)'), 'conflict explained');
await clickText(phone, '.recipe-editor .form-error .btn-primary', 'Save mine');
await phone.waitForFunction((id) => location.hash === `#/recipe/${id}`, { timeout: 5000 }, SOUP).catch(() => {});
const up = last('recipe.update');
check(up && up.args.baseVersion === 2 && up.args.changeNote === 'more carrots' && up.args.data.groups[0].items[0].amount === 600 && up.args.data.groups[0].items[0].grams === 600, `recipe.update (${JSON.stringify({ base: up?.args.baseVersion, note: up?.args.changeNote })})`);
check(up.args.recipe.title.en === 'Carrot ginger soup', 'unchanged title keeps both languages');
await sleep(200);
check((await text(phone, '.detail-foot .versions summary')) === '3 versions', 'three versions now');

// 11. delete my variation
await phone.goto(BASE + `#/recipe/${VARY}`, { waitUntil: 'networkidle2' });
await phone.waitForSelector('.detail-foot .danger');
await clickText(phone, '.detail-foot .danger', 'Delete recipe');
await sleep(400);
check(last('recipe.delete')?.args.id === VARY && (await hash(phone)) === '#/recipes', 'variation deleted');
check(!(await texts(phone, '.recipe-card .card-title')).includes('Spicy spinach omelette'), 'gone from the list');

// 12. desktop: recipes cover the map
const desk = await newPage({ width: 1280, height: 800 });
await desk.goto(BASE + `#/recipe/${SOUP}`, { waitUntil: 'networkidle2' });
await desk.waitForSelector('.recipe-page .recipe-ingredients');
check((await texts(desk, '.sections a')).join('|') === 'Restaurants|Recipes', 'section tabs on desktop');
const width = await desk.$eval('.panel', (el) => el.getBoundingClientRect().width);
check(width > 1200, `recipe page uses the full width (${Math.round(width)} px)`);
await desk.screenshot({ path: `${OUT}/r6-desktop.png` });
await desk.click('.sections a:first-child');
await sleep(300);
check((await desk.evaluate(() => location.hash)) === '#/list' && (await desk.$eval('.panel', (el) => el.getBoundingClientRect().width)) < 500, 'back to restaurants with the map');
await desk.close();

// 13. the avatar maker
await phone.goto(BASE + '#/me', { waitUntil: 'networkidle2' });
await clickText(phone, '.btn', 'Draw an avatar');
await phone.waitForSelector('.avatar-maker');
const rows = await phone.$$('.avatar-maker .maker-row');
check(rows.length >= 4, `maker rows (${rows.length})`);
await phone.$$eval('.avatar-maker .maker-row', (rs) => {
  rs[0].querySelectorAll('.maker-option')[2].click(); // dumpling
});
await sleep(50);
await phone.$$eval('.avatar-maker .maker-row', (rs) => {
  rs[2].querySelectorAll('.maker-option')[8].click(); // a face
  rs[3].querySelectorAll('.maker-option')[1].click(); // first accessory
});
await sleep(50);
await phone.screenshot({ path: `${OUT}/r7-avatar.png` });
await clickText(phone, '.avatar-maker .btn-primary', 'Use as profile picture');
await sleep(400);
const pu = last('profile.update');
const av = pu?.args.avatar;
check(av && av.char === 2 && av.face === 8 && av.acc === 1 && ['tint', 'bg'].every((k) => Number.isInteger(av[k])), `avatar saved (${JSON.stringify(av)})`);
check(!!(await phone.$('.account-btn svg.avatar')), 'account button shows the drawn avatar');

const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
const errors = logs.filter((l) => l.startsWith('[pageerror]') || (l.startsWith('[error]') && !l.includes('favicon')));
check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' / ')}` : ''}`);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
