/**
 * The member's kitchen: pantry ("what I have"), week plan and shopping list. They live only on the
 * devices (localStorage) and are synced between the member's own devices end-to-end encrypted.
 * Every entry carries `at` (last change, ms); deleting leaves a tombstone, so merging two devices'
 * states is "newest entry wins" per id and gives the same result in any order.
 * Pure (no browser APIs): tested in kitchen.test.ts.
 */
import { DIETS, UNITS, type Diet, type Ingredient, type Lang, type LText, type RecipeData, type Unit } from '../types';
import { aisleOfGroup, type Aisle } from './aisles';
import { normalize } from './places';
import { textIn, type RecipeInfo } from './recipes';

export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

interface Stamped {
  id: string;
  /** Last change, ms since 1970. */
  at: number;
  /** Deleted (tombstone, kept so the deletion reaches the other devices). */
  del?: true;
}

export interface PantryItem extends Stamped {
  /** Shown name (in the language it was added in). */
  name: string;
  /** Nutrition food id, if known (matches recipe ingredients by food). */
  food?: string;
}

export interface PlanEntry extends Stamped {
  /** Day, YYYY-MM-DD. */
  date: string;
  slot: MealSlot;
  recipeId?: string;
  /** Free text, or the recipe's title when it was planned (shown if the recipe is gone). */
  title?: string;
  servings?: number;
}

export interface ShopItem extends Stamped {
  name: string;
  amount?: number;
  unit?: Unit;
  food?: string;
  done?: boolean;
  /** Recipes it is for (ids). */
  recipes?: string[];
}

/**
 * A receipt (or prices from the shelf) the member added. The prices themselves are shared with the group
 * without names as rows "q<id>-0" … "q<id>-<n-1>"; only the device knows they are the member's.
 */
export interface Receipt extends Stamped {
  date: string;
  /** Store id. */
  store: string;
  /** Number of price rows. */
  n: number;
  total?: number;
  currency?: string;
  /** Prices seen on the shelf, not a receipt. */
  shelf?: true;
}

export interface KitchenData {
  pantry: Record<string, PantryItem>;
  plan: Record<string, PlanEntry>;
  shop: Record<string, ShopItem>;
  receipts: Record<string, Receipt>;
}

export const KITCHEN_PARTS = ['pantry', 'plan', 'shop', 'receipts'] as const;
export const emptyKitchen = (): KitchenData => ({ pantry: {}, plan: {}, shop: {}, receipts: {} });
const TOMBSTONE_DAYS = 60;

/* ---------- validation (data from storage or another device) ---------- */

const ID = /^[A-Za-z0-9:_-]{1,80}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);

function stamp(id: string, v: Record<string, unknown>): Stamped | null {
  const at = num(v.at, 0, 1e14);
  if (!ID.test(id) || at === undefined) return null;
  return v.del === true ? { id, at, del: true } : { id, at };
}

function cleanPantry(id: string, v: Record<string, unknown>): PantryItem | null {
  const s = stamp(id, v);
  if (!s) return null;
  if (s.del) return { ...s, name: '' };
  const name = str(v.name, 80);
  if (!name) return null;
  const food = str(v.food, 40);
  return { ...s, name, ...(food ? { food } : {}) };
}

function cleanPlan(id: string, v: Record<string, unknown>): PlanEntry | null {
  const s = stamp(id, v);
  if (!s || typeof v.date !== 'string' || !DAY.test(v.date) || !MEAL_SLOTS.includes(v.slot as MealSlot)) return null;
  const out: PlanEntry = { ...s, date: v.date, slot: v.slot as MealSlot };
  if (s.del) return out;
  const recipeId = str(v.recipeId, 80);
  const title = str(v.title, 120);
  const servings = num(v.servings, 1, 100);
  if (!recipeId && !title) return null;
  return { ...out, ...(recipeId ? { recipeId } : {}), ...(title ? { title } : {}), ...(servings ? { servings: Math.round(servings) } : {}) };
}

function cleanShop(id: string, v: Record<string, unknown>): ShopItem | null {
  const s = stamp(id, v);
  if (!s) return null;
  if (s.del) return { ...s, name: '' };
  const name = str(v.name, 100);
  if (!name) return null;
  const out: ShopItem = { ...s, name };
  const amount = num(v.amount, 0, 1e6);
  if (amount) out.amount = amount;
  if (UNITS.includes(v.unit as Unit)) out.unit = v.unit as Unit;
  const food = str(v.food, 40);
  if (food) out.food = food;
  if (v.done === true) out.done = true;
  if (Array.isArray(v.recipes)) {
    const ids = v.recipes.filter((x): x is string => typeof x === 'string' && ID.test(x)).slice(0, 20);
    if (ids.length) out.recipes = ids;
  }
  return out;
}

const RECEIPT_ID = /^[0-9a-f]{16}$/;

function cleanReceipt(id: string, v: Record<string, unknown>): Receipt | null {
  const s = stamp(id, v);
  if (!s || !RECEIPT_ID.test(id) || typeof v.date !== 'string' || !DAY.test(v.date)) return null;
  const store = typeof v.store === 'string' && /^st[0-9a-f]{16}$/.test(v.store) ? v.store : '';
  const n = num(v.n, 1, 100);
  if (!store || !n || !Number.isInteger(n)) return null;
  const out: Receipt = { ...s, date: v.date, store, n };
  if (s.del) return out;
  const total = num(v.total, 0, 1e6);
  if (total) out.total = total;
  if (typeof v.currency === 'string' && /^[A-Z]{3}$/.test(v.currency)) out.currency = v.currency;
  if (v.shelf === true) out.shelf = true;
  return out;
}

const CLEAN = { pantry: cleanPantry, plan: cleanPlan, shop: cleanShop, receipts: cleanReceipt } as const;
const LIMIT = { pantry: 1500, plan: 2000, shop: 1500, receipts: 1000 } as const;

/** A well-formed KitchenData from anything (drops what doesn't fit). */
export function cleanKitchen(raw: unknown): KitchenData {
  const out = emptyKitchen();
  if (!raw || typeof raw !== 'object') return out;
  for (const part of KITCHEN_PARTS) {
    const src = (raw as Record<string, unknown>)[part];
    if (!src || typeof src !== 'object') continue;
    const target = out[part] as Record<string, Stamped>;
    let n = 0;
    for (const [id, v] of Object.entries(src as Record<string, unknown>)) {
      if (n >= LIMIT[part] || !v || typeof v !== 'object') continue;
      const item = CLEAN[part](id, v as Record<string, unknown>);
      if (item) {
        target[id] = item;
        n++;
      }
    }
  }
  return out;
}

/* ---------- merging ---------- */

/** Deterministic: newer wins; on a tie the larger JSON (so both devices pick the same). */
function newer<T extends Stamped>(a: T | undefined, b: T | undefined): T | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

/** Merges another device's state into ours. Returns `a` itself when nothing changes. */
export function mergeKitchen(a: KitchenData, b: KitchenData): KitchenData {
  let changed = false;
  const out = { ...a };
  for (const part of KITCHEN_PARTS) {
    const mine = a[part] as Record<string, Stamped>;
    const theirs = b[part] as Record<string, Stamped>;
    let next: Record<string, Stamped> | null = null;
    for (const [id, item] of Object.entries(theirs)) {
      const win = newer(mine[id], item);
      if (win !== mine[id]) {
        next ??= { ...mine };
        next[id] = win!;
      }
    }
    if (next) {
      changed = true;
      (out as Record<string, unknown>)[part] = next;
    }
  }
  return changed ? out : a;
}

/** Forgets tombstones older than 60 days (by then every device has seen them). */
export function purgeTombstones(d: KitchenData, now: number): KitchenData {
  const limit = now - TOMBSTONE_DAYS * 864e5;
  let changed = false;
  const out = { ...d };
  for (const part of KITCHEN_PARTS) {
    const src = d[part] as Record<string, Stamped>;
    const stale = Object.values(src).filter((x) => x.del && x.at < limit);
    if (!stale.length) continue;
    const next = { ...src };
    for (const x of stale) delete next[x.id];
    (out as Record<string, unknown>)[part] = next;
    changed = true;
  }
  return changed ? out : d;
}

/** Same text for the same content (keys sorted), whatever order the entries were added in. */
export function canonicalKitchen(d: KitchenData): string {
  const sortObj = (o: Record<string, unknown>) =>
    Object.keys(o)
      .sort()
      .map((k) => [k, o[k]]);
  return JSON.stringify(
    KITCHEN_PARTS.map((p) =>
      sortObj(d[p] as Record<string, unknown>).map(([k, v]) => [k, sortObj(v as Record<string, unknown>)]),
    ),
  );
}

/** Short fingerprint of the content (cyrb53), to tell whether another device already has it. */
export function kitchenHash(d: KitchenData): string {
  const s = canonicalKitchen(d);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export const live = <T extends Stamped>(map: Record<string, T>): T[] => Object.values(map).filter((x) => !x.del);

/* ---------- days ---------- */

const pad = (n: number) => String(n).padStart(2, '0');
/** Local calendar day of a date, YYYY-MM-DD. */
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // noon: no daylight-saving surprises
};
export const addDays = (day: string, n: number) => {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
/** Monday of the week the day is in. */
export const weekStart = (day: string) => addDays(day, -((parseDay(day).getDay() + 6) % 7));
export const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));
export const dayDate = parseDay;

/* ---------- ingredients: keys, basics, what I have ---------- */

const words = (s: string) =>
  normalize(s)
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Normalised name for matching ("Red onions" → "red onions"). */
export const nameKey = (s: string) => words(s).join(' ');

/** Key of an ingredient for grouping: the food it is, else its name. */
export function itemKey(food: string | undefined, name: string): string {
  return food ? `f:${food}` : `n:${nameKey(name)}`;
}

/** Both language versions of a text. */
export const textsOf = (v: LText | undefined): string[] => (!v ? [] : typeof v === 'string' ? [v] : [v.en, v.de].filter((x): x is string => !!x));

const BASIC_WORDS = new Set(
  ('salt salz sea meersalz fine coarse grob fein table kosher iodised iodized jodsalz kochsalz pepper pfeffer black schwarz schwarzer ground gemahlen gemahlener freshly frisch ' +
    'water wasser tap leitungswasser cold warm hot boiling lukewarm kaltes kalt warmes heisses lauwarmes lauwarm kochendes ' +
    'oil ol olive oliven olivenol extra virgin natives vegetable pflanzenol sunflower sonnenblumenol rapeseed rapsol canola neutral neutrales neutrals speiseol cooking frying bratol ' +
    'and und or oder to taste nach belieben etwas some a little prise pinch of').split(' '),
);
const BASIC_CORE = new Set(['salt', 'salz', 'meersalz', 'jodsalz', 'kochsalz', 'pepper', 'pfeffer', 'water', 'wasser', 'leitungswasser', 'oil', 'ol', 'olivenol', 'pflanzenol', 'sonnenblumenol', 'rapsol', 'speiseol', 'bratol']);

/** Salt, pepper, water and cooking oil: assumed to be at home when the member says so. */
export function isBasic(name: LText | undefined): boolean {
  return textsOf(name).some((n) => {
    const w = words(n);
    return w.length > 0 && w.every((x) => BASIC_WORDS.has(x)) && w.some((x) => BASIC_CORE.has(x));
  });
}

const OPTIONAL = /\b(optional|optionally|if you like|if desired|if available|for garnish|to garnish|wahlweise|nach belieben|falls vorhanden|zum garnieren)\b/;

/** "optional", "if you like", "nach Belieben" … in the name or note: the recipe works without it. */
export function isOptional(item: Pick<Ingredient, 'name' | 'note'>): boolean {
  return [...textsOf(item.name), ...textsOf(item.note)].some((t) => OPTIONAL.test(nameKey(t)));
}

/** An inflection ending of a word, if any ("n" only after l or r: "Nudeln", "Zwiebeln", not "onion"). */
function ending(w: string): string | undefined {
  return ['es', 'en', 'e', 'n', 's'].find((e) => w.length - e.length >= 3 && w.endsWith(e) && (e !== 'n' || /[lr]n$/.test(w)));
}

/**
 * Word without its plural or inflection ending, so that a singular and its plural end up the same:
 * "noodles"/"noodle", "Nudeln"/"Nudel", "Karotten"/"Karotte", "onions"/"onion", "chickens"/"chicken",
 * "berries"/"berry".
 */
export function stem(w: string): string {
  if (w.length >= 6 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  const end = ending(w);
  if (!end) return w;
  const s = w.slice(0, -end.length);
  if (end !== 's') return s;
  const more = ending(s); // the plural of a word that has an ending itself ("chicken-s")
  return more ? s.slice(0, -more.length) : s;
}

/**
 * Words that make a different product of an ingredient ("seasoning mix", "Würzmischung", "onion powder",
 * "Gemüsebrühe"): such an ingredient is only matched exactly, never by a similar pantry item.
 */
const PRODUCT_WORDS = [
  'mix', 'mischung', 'seasoning', 'sauce', 'sosse', 'sose', 'paste', 'powder', 'pulver', 'stock', 'bruhe', 'fond', 'broth',
  'dressing', 'marinade', 'fix', 'syrup', 'sirup', 'extract', 'extrakt', 'essence', 'essenz', 'aroma', 'juice', 'saft',
  'flour', 'mehl', 'flakes', 'flocken', 'chips', 'butter', 'milch', 'milk', 'cream', 'creme', 'jam', 'marmelade', 'oil', 'ol',
];
function productWords(stems: string[]): Set<string> {
  const out = new Set<string>();
  for (const w of stems) for (const p of PRODUCT_WORDS) if (w === p || w === stem(p) || (w.length > p.length + 2 && w.endsWith(p))) out.add(p);
  return out;
}

/** A name as word stems, the head word last ("Tofu, firm" → [tofu]; "Rote Zwiebeln" → [rot, zwiebel]). */
function nameStems(name: string): string[] {
  const main = name.split(',')[0].replace(/\([^)]*\)/g, ' ');
  return words(main).map(stem);
}

/** Same head word, also as the end of a German compound ("Tiefkühlerbsen" ~ "Erbsen"). */
const sameHead = (a: string, b: string) => a === b || (b.length >= 4 && a.endsWith(b)) || (a.length >= 4 && b.endsWith(a));

/** Aisles where one variety stands in for another (soba for wok noodles, red for brown lentils). */
const SWAP_AISLES = new Set<Aisle>(['veg', 'fruit', 'grains', 'legumes', 'bread']);

interface HaveItem {
  name: string;
  food?: string;
  group?: number;
  /** Stems of the item's names (its own, and its food's names in both languages). */
  names: string[][];
  products: Set<string>;
}

export interface Have {
  foods: Set<string>;
  names: Set<string>;
  basics: boolean;
  items: HaveItem[];
  groupOf: (food: string) => number | undefined;
}

/** Names of a food in both languages (from the catalog), for matching a pantry item in either language. */
export type FoodNames = (food: string) => string[];

export function haveFrom(
  pantry: PantryItem[],
  basics: boolean,
  groupOf: (food: string) => number | undefined = () => undefined,
  foodNames: FoodNames = () => [],
): Have {
  const foods = new Set<string>();
  const names = new Set<string>();
  const items: HaveItem[] = [];
  for (const p of pantry) {
    if (p.food) foods.add(p.food);
    names.add(nameKey(p.name));
    const all = [p.name, ...(p.food ? foodNames(p.food) : [])];
    const stems = all.map(nameStems).filter((s) => s.length);
    items.push({ name: p.name, food: p.food, group: p.food ? groupOf(p.food) : undefined, names: stems, products: productWords(stems.flat()) });
  }
  return { foods, names, basics, items, groupOf };
}

export type ItemMatch = { kind: 'have' } | { kind: 'basic' } | { kind: 'swap'; using: string };

/**
 * Whether the member has an ingredient, and how:
 * - have: the same food or the same name (either language)
 * - basic: salt, pepper, oil or water, when the member counts those as always at home
 * - swap: a similar item: the general one for a specific one or the other way round ("Nudeln" for
 *   "Soba-Nudeln", "Erbsen" for "Tiefkühlerbsen"), or another variety in the same aisle ("soba" for
 *   "wok noodles"). Foods of different aisles never match (bell pepper ≠ black pepper), and products
 *   like "seasoning mix" or "onion powder" only match exactly.
 */
export function matchItem(item: Pick<Ingredient, 'name' | 'food'>, have: Have): ItemMatch | null {
  if (item.food && have.foods.has(item.food)) return { kind: 'have' };
  const texts = textsOf(item.name);
  if (texts.some((n) => have.names.has(nameKey(n)))) return { kind: 'have' };
  if (have.basics && isBasic(item.name)) return { kind: 'basic' };

  const stems = texts.map(nameStems).filter((s) => s.length);
  if (!stems.length) return null;
  const products = productWords(stems.flat());
  const group = item.food ? have.groupOf(item.food) : undefined;
  let sibling: HaveItem | null = null;
  for (const h of have.items) {
    if (group && h.group && aisleOfGroup(group) !== aisleOfGroup(h.group)) continue;
    if ([...products].some((p) => !h.products.has(p))) continue;
    for (const a of stems) {
      for (const b of h.names) {
        if (!sameHead(a[a.length - 1], b[b.length - 1])) continue;
        const restA = a.slice(0, -1);
        const restB = b.slice(0, -1);
        // the same words, only another form ("Zwiebeln" ~ "Zwiebel"): that's it
        if (a.join(' ') === b.join(' ')) return { kind: 'have' };
        // one is the other with more detail ("red onion" ~ "onion")
        if (restA.every((w) => restB.includes(w)) || restB.every((w) => restA.includes(w))) return { kind: 'swap', using: h.name };
        // two varieties of the same thing: only for known foods of the same aisle
        if (!sibling && a[a.length - 1] === b[b.length - 1] && group && h.group && SWAP_AISLES.has(aisleOfGroup(group))) sibling = h;
      }
    }
  }
  return sibling ? { kind: 'swap', using: sibling.name } : null;
}

/** Whether the member has an ingredient (any kind of match). */
export function hasItem(item: Pick<Ingredient, 'name' | 'food'>, have: Have): boolean {
  return matchItem(item, have) !== null;
}

/* ---------- what can I cook ---------- */

export interface CookOption {
  info: RecipeInfo;
  /** Needed and not at home. */
  missing: Ingredient[];
  /** Optional and not at home (doesn't count as missing). */
  optional: Ingredient[];
  /** Ingredients a similar pantry item stands in for. */
  swaps: { item: Ingredient; using: string }[];
  /** Ingredients at home (also swaps; basics not counted). */
  matched: number;
  total: number;
}

function cookOption(info: RecipeInfo, have: Have): CookOption | null {
  const items = (info.data?.groups ?? []).flatMap((g) => g.items);
  if (!items.length) return null;
  const out: CookOption = { info, missing: [], optional: [], swaps: [], matched: 0, total: items.length };
  for (const i of items) {
    const m = matchItem(i, have);
    if (!m) (isOptional(i) ? out.optional : out.missing).push(i);
    else if (m.kind === 'swap') {
      out.swaps.push({ item: i, using: m.using });
      out.matched++;
    } else if (m.kind === 'have') out.matched++;
  }
  return out;
}

const byFit = (a: CookOption, b: CookOption) =>
  a.missing.length - b.missing.length ||
  a.swaps.length - b.swaps.length ||
  (b.info.rating.overall ?? 0) - (a.info.rating.overall ?? 0) ||
  textIn(a.info.recipe.title, 'en').localeCompare(textIn(b.info.recipe.title, 'en'));

/** Recipes with at most `maxMissing` ingredients missing: fewest missing first, then fewest swaps, then the best rated. */
export function cookOptions(infos: RecipeInfo[], have: Have, maxMissing = 2): CookOption[] {
  const out: CookOption[] = [];
  for (const info of infos) {
    const o = cookOption(info, have);
    if (o && o.missing.length <= maxMissing) out.push(o);
  }
  return out.sort(byFit);
}

/** The recipes closest to what's at home (at least one ingredient at home), for when none is within the limit. */
export function closestOptions(infos: RecipeInfo[], have: Have, limit = 3): CookOption[] {
  const out: CookOption[] = [];
  for (const info of infos) {
    const o = cookOption(info, have);
    if (o && o.matched > 0) out.push(o);
  }
  return out.sort(byFit).slice(0, limit);
}

export interface PantryCandidate {
  key: string;
  name: string;
  food?: string;
  /** How many recipes use it. */
  uses: number;
}

/** The ingredients of all recipes, one per food (or name), most used first: what the pantry picker offers. */
export function ingredientCandidates(infos: RecipeInfo[], lang: Lang): PantryCandidate[] {
  const map = new Map<string, { names: Map<string, number>; food?: string; recipes: Set<string> }>();
  for (const info of infos) {
    for (const item of (info.data?.groups ?? []).flatMap((g) => g.items)) {
      const name = textIn(item.name, lang).trim();
      if (!name) continue;
      const key = itemKey(item.food, textIn(item.name, 'en') || name);
      let c = map.get(key);
      if (!c) map.set(key, (c = { names: new Map(), food: item.food, recipes: new Set() }));
      c.names.set(name, (c.names.get(name) ?? 0) + 1);
      c.recipes.add(info.recipe.id);
    }
  }
  return [...map.entries()]
    .map(([key, c]) => {
      const name = [...c.names.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
      return { key, name, ...(c.food ? { food: c.food } : {}), uses: c.recipes.size };
    })
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name, lang));
}

/* ---------- shopping list from the week plan ---------- */

/** Units that add up: weights in g, volumes in ml; others only with the same unit. */
const BASE: Partial<Record<Unit, [Unit, number]>> = { g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], l: ['ml', 1000] };

export interface ShopDraft {
  key: string;
  name: string;
  amount?: number;
  unit?: Unit;
  food?: string;
  recipes: string[];
  /** The member has it (pantry or basics). */
  have: boolean;
}

/**
 * Ingredients of the planned recipes, scaled to the planned servings and added up per food and unit
 * (g/kg and ml/l combined; larger amounts shown in kg / l).
 */
export function shoppingFromPlan(entries: PlanEntry[], recipeData: (id: string) => RecipeData | null, have: Have, lang: Lang): ShopDraft[] {
  const map = new Map<string, ShopDraft & { noAmount: boolean }>();
  for (const e of entries) {
    if (e.del || !e.recipeId) continue;
    const data = recipeData(e.recipeId);
    if (!data) continue;
    const factor = e.servings && data.servings ? e.servings / data.servings : 1;
    for (const item of data.groups.flatMap((g) => g.items)) {
      const name = textIn(item.name, lang).trim();
      if (!name) continue;
      const base = item.unit ? BASE[item.unit] : undefined;
      const unit = base ? base[0] : item.unit;
      const amount = item.amount != null ? item.amount * factor * (base ? base[1] : 1) : undefined;
      const key = `${itemKey(item.food, textIn(item.name, 'en') || name)}|${unit ?? ''}`;
      let d = map.get(key);
      if (!d) {
        d = { key, name, unit, ...(item.food ? { food: item.food } : {}), recipes: [], have: hasItem(item, have), noAmount: false };
        map.set(key, d);
      }
      if (amount != null) d.amount = (d.amount ?? 0) + amount;
      else d.noAmount = true;
      if (!d.recipes.includes(e.recipeId)) d.recipes.push(e.recipeId);
    }
  }
  return [...map.values()]
    .map(({ noAmount: _, ...d }) => {
      if (d.amount != null && d.unit === 'g' && d.amount >= 1000) return { ...d, amount: d.amount / 1000, unit: 'kg' as Unit };
      if (d.amount != null && d.unit === 'ml' && d.amount >= 1000) return { ...d, amount: d.amount / 1000, unit: 'l' as Unit };
      return d;
    })
    .sort((a, b) => Number(a.have) - Number(b.have) || a.name.localeCompare(b.name, lang));
}

/** Whether the list already has an open item for the same food / name. */
export function onList(shop: ShopItem[], d: { food?: string; name: string }): boolean {
  const n = nameKey(d.name);
  return shop.some((s) => !s.del && !s.done && ((d.food && s.food === d.food) || nameKey(s.name) === n));
}

/* ---------- AI prompt: recipe ideas from what I have ---------- */

export interface IdeaOptions {
  servings: number;
  /** Max minutes, 0 = any. */
  minutes: number;
  diets: Diet[];
  /** Strictly what I have (plus basics) vs. a few extra items allowed. */
  strict: boolean;
  count: number;
}

const DIET_WORDS: Record<Lang, Record<Diet, string>> = {
  en: { vegan: 'vegan', vegetarian: 'vegetarian', gluten_free: 'gluten-free', lactose_free: 'lactose-free', halal: 'halal' },
  de: { vegan: 'vegan', vegetarian: 'vegetarisch', gluten_free: 'glutenfrei', lactose_free: 'laktosefrei', halal: 'halal' },
};

/** Prompt for any AI chat assistant: recipe ideas from the selected ingredients. */
export function ideasPrompt(ingredients: string[], basics: boolean, o: IdeaOptions, lang: Lang): string {
  const diets = DIETS.filter((d) => o.diets.includes(d)).map((d) => DIET_WORDS[lang][d]);
  if (lang === 'de') {
    const wishes = [
      `für ${o.servings} ${o.servings === 1 ? 'Portion' : 'Portionen'}`,
      o.minutes ? `in höchstens ${o.minutes} Minuten fertig` : '',
      diets.length ? diets.join(', ') : '',
    ].filter(Boolean);
    return [
      `Ich habe diese Zutaten zu Hause: ${ingredients.join(', ')}.${basics ? ' Salz, Pfeffer, Öl und Wasser habe ich auch.' : ''}`,
      '',
      `Schlag mir ${o.count} Rezepte vor, die ich damit kochen kann – ${wishes.join(', ')}.`,
      o.strict
        ? '- Verwende nur diese Zutaten (und die Grundzutaten). Nicht alle müssen vorkommen.'
        : '- Verwende hauptsächlich diese Zutaten. Pro Rezept darfst du höchstens 2 weitere übliche Zutaten dazunehmen – markiere sie mit „(kaufen)“.',
      '- Möglichst verschiedene Rezepte (z. B. unterschiedliche Küchen oder Zubereitungsarten).',
      '',
      'Für jedes Rezept: Name, ein Satz Beschreibung, Zeit, Zutatenliste mit Mengen und kurze nummerierte Schritte.',
      'Antworte auf Deutsch.',
    ].join('\n');
  }
  const wishes = [
    `for ${o.servings} ${o.servings === 1 ? 'serving' : 'servings'}`,
    o.minutes ? `ready in at most ${o.minutes} minutes` : '',
    diets.length ? diets.join(', ') : '',
  ].filter(Boolean);
  return [
    `I have these ingredients at home: ${ingredients.join(', ')}.${basics ? ' I also have salt, pepper, oil and water.' : ''}`,
    '',
    `Suggest ${o.count} recipes I can cook with them – ${wishes.join(', ')}.`,
    o.strict
      ? '- Use only these ingredients (and the basics). Not all of them have to be used.'
      : '- Use mainly these ingredients. You may add at most 2 other common ingredients per recipe – mark them with "(to buy)".',
    '- Make the recipes different from each other (e.g. different cuisines or ways of cooking).',
    '',
    'For each recipe: name, a one-sentence description, time, ingredient list with amounts and short numbered steps.',
    'Answer in English.',
  ].join('\n');
}

/** Shopping list as plain text (to paste into a chat or notes app). */
export function shoppingText(items: { name: string; amount?: string; done?: boolean }[]): string {
  return items.map((i) => `${i.done ? '☑' : '☐'} ${[i.amount, i.name].filter(Boolean).join(' ')}`).join('\n');
}

/** "2 kg potatoes" → {amount: 2, unit: 'kg', name: 'potatoes'}; "1,5 l Milch"; "3 Zwiebeln"; "Brot". */
export function parseShopLine(line: string): { name: string; amount?: number; unit?: Unit } {
  const s = line.trim().replace(/\s+/g, ' ').slice(0, 100);
  const m = /^(\d+(?:[.,]\d+)?)\s*(g|kg|ml|l)?\.?\s+(.+)$/i.exec(s);
  if (!m) return { name: s };
  const amount = Number(m[1].replace(',', '.'));
  if (!(amount > 0)) return { name: s };
  return { name: m[3], amount, ...(m[2] ? { unit: m[2].toLowerCase() as Unit } : {}) };
}
