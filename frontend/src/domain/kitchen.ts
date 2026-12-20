/**
 * The member's kitchen: pantry ("what I have"), week plan and shopping list. They live only on the
 * devices (localStorage) and are synced between the member's own devices end-to-end encrypted.
 * Every entry carries `at` (last change, ms); deleting leaves a tombstone, so merging two devices'
 * states is "newest entry wins" per id and gives the same result in any order.
 * Pure (no browser APIs): tested in kitchen.test.ts.
 */
import { DIETS, UNITS, type Diet, type Ingredient, type Lang, type LText, type RecipeData, type Unit } from '../types';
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

export interface KitchenData {
  pantry: Record<string, PantryItem>;
  plan: Record<string, PlanEntry>;
  shop: Record<string, ShopItem>;
}

export const KITCHEN_PARTS = ['pantry', 'plan', 'shop'] as const;
export const emptyKitchen = (): KitchenData => ({ pantry: {}, plan: {}, shop: {} });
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

const CLEAN = { pantry: cleanPantry, plan: cleanPlan, shop: cleanShop } as const;
const LIMIT = { pantry: 1500, plan: 2000, shop: 1500 } as const;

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
  ('salt salz sea meersalz fine coarse grob fein table kosher pepper pfeffer black schwarz schwarzer ground gemahlen gemahlener freshly frisch frisch ' +
    'water wasser tap leitungswasser cold warm hot boiling lukewarm kaltes kalt warmes heisses heisses lauwarmes lauwarm kochendes ' +
    'oil ol olive oliven olivenol extra virgin natives vegetable pflanzenol sunflower sonnenblumenol rapeseed rapsol canola neutral neutrales neutrals speiseol ' +
    'and und or oder to taste nach belieben etwas some a little prise pinch of').split(' '),
);
const BASIC_CORE = new Set(['salt', 'salz', 'meersalz', 'pepper', 'pfeffer', 'water', 'wasser', 'leitungswasser', 'oil', 'ol', 'olivenol', 'pflanzenol', 'sonnenblumenol', 'rapsol', 'speiseol']);

/** Salt, pepper, water and cooking oil: assumed to be at home when the member says so. */
export function isBasic(name: LText | undefined): boolean {
  return textsOf(name).some((n) => {
    const w = words(n);
    return w.length > 0 && w.every((x) => BASIC_WORDS.has(x)) && w.some((x) => BASIC_CORE.has(x));
  });
}

export interface Have {
  foods: Set<string>;
  names: Set<string>;
  basics: boolean;
}

export function haveFrom(pantry: PantryItem[], basics: boolean): Have {
  const foods = new Set<string>();
  const names = new Set<string>();
  for (const p of pantry) {
    if (p.food) foods.add(p.food);
    names.add(nameKey(p.name));
  }
  return { foods, names, basics };
}

/** Whether the member has an ingredient: same food, same name (either language), or a basic. */
export function hasItem(item: Pick<Ingredient, 'name' | 'food'>, have: Have): boolean {
  if (item.food && have.foods.has(item.food)) return true;
  if (textsOf(item.name).some((n) => have.names.has(nameKey(n)))) return true;
  return have.basics && isBasic(item.name);
}

/* ---------- what can I cook ---------- */

export interface CookOption {
  info: RecipeInfo;
  missing: Ingredient[];
  total: number;
}

/** Recipes with at most `maxMissing` ingredients missing: fewest missing first, then the best rated. */
export function cookOptions(infos: RecipeInfo[], have: Have, maxMissing = 2): CookOption[] {
  const out: CookOption[] = [];
  for (const info of infos) {
    const items = (info.data?.groups ?? []).flatMap((g) => g.items);
    if (!items.length) continue;
    const missing = items.filter((i) => !hasItem(i, have));
    if (missing.length <= maxMissing) out.push({ info, missing, total: items.length });
  }
  return out.sort(
    (a, b) =>
      a.missing.length - b.missing.length ||
      (b.info.rating.overall ?? 0) - (a.info.rating.overall ?? 0) ||
      textIn(a.info.recipe.title, 'en').localeCompare(textIn(b.info.recipe.title, 'en')),
  );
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
