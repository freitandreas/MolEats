/**
 * Reads a recipe (format moleats.recipe.v1) from an LLM answer, tolerantly: finds the JSON in chat
 * text, repairs common slips, understands amounts ("1½", "1 1/2", "2-3", "0,5") and unit words in
 * both languages. Pure: tested in recipes.test.ts.
 */
import { DIETS, RECIPE_COURSES, type BiText, type Diet, type DietFlag, type Ingredient, type IngredientGroup, type RecipeCourse, type RecipeData, type Unit } from '../types';
import { RECIPE_TAGS } from './labels';
import { scanBalanced, tryParse, wikiTitle } from './menuImport';
import { cuisineKey } from './osm';

export const RECIPE_FORMAT = 'moleats.recipe.v1';
export const MAX_RECIPE_ITEMS = 100;
export const MAX_RECIPE_STEPS = 50;

/** An ingredient from the answer; `generic` is the plain English food name used to find its nutrition. */
export interface ImportIngredient extends Ingredient {
  generic?: string;
}

export interface RecipeFields {
  title?: BiText;
  description?: BiText;
  course?: RecipeCourse;
  cuisines: string[];
  tags: string[];
  conceptKey?: string;
  sourceUrl?: string;
  diet: Partial<Record<Diet, DietFlag>>;
}

export type RecipeProblem = 'no_data' | 'wrong_type' | 'not_a_recipe' | 'cannot_access' | 'no_ingredients';
export type RecipeNotice =
  | { code: 'json_repaired' }
  | { code: 'units_unknown'; n: number }
  | { code: 'servings_missing' }
  | { code: 'no_steps' }
  | { code: 'too_many'; n: number }
  /** Amounts the assistant estimated (the recipe gave none). */
  | { code: 'estimated'; names: BiText[] }
  /** Ingredients without amount and weight: left out of the nutrition table until a weight is entered. */
  | { code: 'no_weight'; names: BiText[] };

export interface RecipeImport {
  problem?: RecipeProblem;
  otherType?: string;
  notices: RecipeNotice[];
  recipe: RecipeFields;
  data: Omit<RecipeData, 'groups'> & { groups: (IngredientGroup & { items: ImportIngredient[] })[] };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

function str(v: unknown, max: number): string {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, max);
}

function bi(v: unknown, max: number): BiText | undefined {
  if (typeof v === 'string') {
    const s = str(v, max);
    return s ? { en: s } : undefined;
  }
  if (!isObj(v)) return undefined;
  const out: BiText = {};
  const de = str(v.de, max);
  const en = str(v.en, max);
  if (de) out.de = de;
  if (en) out.en = en;
  return out.de || out.en ? out : undefined;
}

const UNIT_WORDS: Record<string, Unit> = {
  g: 'g', gr: 'g', gram: 'g', grams: 'g', gramm: 'g',
  kg: 'kg', kilo: 'kg', kilogram: 'kg', kilograms: 'kg', kilogramm: 'kg',
  ml: 'ml', milliliter: 'ml', millilitre: 'ml', milliliters: 'ml',
  l: 'l', liter: 'l', litre: 'l', liters: 'l', litres: 'l', ltr: 'l',
  cl: 'ml', dl: 'ml',
  tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', tl: 'tsp', teelöffel: 'tsp',
  tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', el: 'tbsp', esslöffel: 'tbsp',
  cup: 'cup', cups: 'cup', tasse: 'cup', tassen: 'cup',
  pinch: 'pinch', pinches: 'pinch', prise: 'pinch', prisen: 'pinch',
  piece: 'piece', pieces: 'piece', pc: 'piece', pcs: 'piece', stück: 'piece', stk: 'piece', whole: 'piece',
  clove: 'clove', cloves: 'clove', zehe: 'clove', zehen: 'clove',
  slice: 'slice', slices: 'slice', scheibe: 'slice', scheiben: 'slice',
  can: 'can', cans: 'can', tin: 'can', tins: 'can', dose: 'can', dosen: 'can',
  bunch: 'bunch', bunches: 'bunch', bund: 'bunch',
  stalk: 'stalk', stalks: 'stalk', stange: 'stalk', stangen: 'stalk', stängel: 'stalk',
  leaf: 'leaf', leaves: 'leaf', blatt: 'leaf', blätter: 'leaf',
  sprig: 'sprig', sprigs: 'sprig', zweig: 'sprig', zweige: 'sprig',
  handful: 'handful', handfuls: 'handful', handvoll: 'handful',
  pack: 'pack', packs: 'pack', package: 'pack', packet: 'pack', packung: 'pack', pkg: 'pack', päckchen: 'pack',
};
/** cl and dl are converted to ml. */
const UNIT_FACTOR: Record<string, number> = { cl: 10, dl: 100 };

/** "" (no unit) → undefined; unknown → null. */
export function parseUnit(v: unknown): { unit: Unit | undefined; factor: number } | null {
  const s = str(v, 30).toLowerCase().replace(/\.$/, '');
  if (!s) return { unit: undefined, factor: 1 };
  const unit = UNIT_WORDS[s];
  return unit ? { unit, factor: UNIT_FACTOR[s] ?? 1 } : null;
}

const VULGAR: Record<string, number> = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };

/** 2, "2", "0,5", "1/2", "1 1/2", "1½", "2-3" (→ 2.5). Null when there is none ("to taste"). */
export function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  let s = str(v, 30).replace(',', '.');
  if (!s) return null;
  const range = /^([\d.\s/½⅓⅔¼¾⅛]+)\s*[-–]\s*([\d.\s/½⅓⅔¼¾⅛]+)$/.exec(s);
  if (range) {
    const a = parseAmount(range[1]);
    const b = parseAmount(range[2]);
    return a != null && b != null ? (a + b) / 2 : a ?? b;
  }
  let total = 0;
  for (const [ch, val] of Object.entries(VULGAR)) {
    if (s.includes(ch)) {
      total += val;
      s = s.replace(ch, ' ');
    }
  }
  for (const part of s.trim().split(/\s+/).filter(Boolean)) {
    const frac = /^(\d+)\/(\d+)$/.exec(part);
    if (frac) total += Number(frac[1]) / Number(frac[2]);
    else if (/^\d+(\.\d+)?$/.test(part)) total += Number(part);
    else return total > 0 ? total : null;
  }
  return total > 0 && Number.isFinite(total) ? Math.round(total * 1000) / 1000 : null;
}

const FLAGS: DietFlag[] = ['yes', 'no', 'on_request', 'unknown'];

function findRecipeBlock(text: string): { block: Obj | null; other?: string; repaired: boolean } {
  let i = text.indexOf('{');
  let other: string | undefined;
  while (i !== -1) {
    const end = scanBalanced(text, i);
    if (end === -1) break;
    const parsed = tryParse(text.slice(i, end));
    if (parsed && isObj(parsed.value)) {
      const format = str(parsed.value.format, 40);
      if (format.startsWith('moleats.recipe') || (!format && ('groups' in parsed.value || 'steps' in parsed.value))) {
        return { block: parsed.value, repaired: parsed.repaired };
      }
      if (format.startsWith('moleats.')) other = format.replace(/^moleats\.|\.v\d+$/g, '');
      i = text.indexOf('{', end);
    } else {
      i = text.indexOf('{', i + 1);
    }
  }
  return { block: null, other, repaired: false };
}

export function parseRecipeAnswer(answer: string): RecipeImport {
  const result: RecipeImport = {
    notices: [],
    recipe: { cuisines: [], tags: [], diet: {} },
    data: { servings: 2, groups: [], steps: [] },
  };
  const found = findRecipeBlock(answer);
  if (!found.block) return { ...result, problem: found.other ? 'wrong_type' : 'no_data', otherType: found.other };
  const b = found.block;
  if (found.repaired) result.notices.push({ code: 'json_repaired' });
  const status = str(b.status, 30);
  if (status === 'not_a_recipe' || status === 'cannot_access') return { ...result, problem: status };

  const r = isObj(b.recipe) ? b.recipe : b;
  const f = result.recipe;
  f.title = bi(r.title, 120);
  f.description = bi(r.description, 1000);
  const course = str(r.course, 20).toLowerCase();
  if ((RECIPE_COURSES as string[]).includes(course)) f.course = course as RecipeCourse;
  for (const c of Array.isArray(r.cuisines) ? r.cuisines : typeof r.cuisine === 'string' ? [r.cuisine] : []) {
    const key = cuisineKey(str(c, 40));
    if (key && !f.cuisines.includes(key) && f.cuisines.length < 3) f.cuisines.push(key);
  }
  for (const t of Array.isArray(r.tags) ? r.tags : []) {
    const key = str(t, 30).toLowerCase().replace(/[\s-]+/g, '_');
    if (RECIPE_TAGS[key] && !f.tags.includes(key)) f.tags.push(key);
  }
  const concept = wikiTitle(r.conceptKey);
  if (concept) f.conceptKey = concept;
  const src = str(r.sourceUrl, 300);
  if (/^https?:\/\/[^\s<>"'`]+$/i.test(src)) f.sourceUrl = src;
  if (isObj(r.diet)) {
    for (const d of DIETS) {
      const v = str(r.diet[d], 20).toLowerCase() as DietFlag;
      if (FLAGS.includes(v) && v !== 'unknown') f.diet[d] = v;
    }
  }

  const servings = parseAmount(r.servings ?? b.servings);
  if (servings && servings >= 1 && servings <= 100) result.data.servings = Math.round(servings);
  else result.notices.push({ code: 'servings_missing' });
  for (const k of ['prepMin', 'cookMin'] as const) {
    const n = Number(r[k] ?? b[k]);
    if (Number.isFinite(n) && n >= 0 && n <= 10080) result.data[k] = Math.round(n);
  }

  let unknownUnits = 0;
  let count = 0;
  const estimated: BiText[] = [];
  const noWeight: BiText[] = [];
  const rawGroups = Array.isArray(b.groups) ? b.groups : Array.isArray(b.ingredients) ? [{ items: b.ingredients }] : [];
  for (const g of rawGroups) {
    if (!isObj(g) || !Array.isArray(g.items)) continue;
    const items: ImportIngredient[] = [];
    for (const x of g.items) {
      if (!isObj(x)) continue;
      const name = bi(x.name, 100);
      if (!name) continue;
      if (count >= MAX_RECIPE_ITEMS) {
        count++;
        continue;
      }
      count++;
      const item: ImportIngredient = { name };
      const amount = parseAmount(x.amount);
      const unit = parseUnit(x.unit);
      let note = bi(x.note, 150);
      if (unit === null) {
        unknownUnits++;
        const word = str(x.unit, 30);
        note = note ? { de: [word, note.de].filter(Boolean).join(', '), en: [word, note.en].filter(Boolean).join(', ') } : { de: word, en: word };
      }
      if (amount != null) item.amount = Math.round(amount * (unit?.factor ?? 1) * 1000) / 1000;
      if (unit?.unit) item.unit = unit.unit;
      if (note) item.note = note;
      const grams = Number(x.grams);
      if (Number.isFinite(grams) && grams > 0 && grams <= 100000) item.grams = Math.round(grams * 10) / 10;
      const wiki = wikiTitle(x.wiki);
      if (wiki) item.wiki = wiki;
      const generic = str(x.generic, 80);
      if (generic) item.generic = generic;
      if (x.estimated === true && item.amount != null) estimated.push(name);
      if (item.amount == null && item.grams == null) noWeight.push(name);
      items.push(item);
    }
    if (items.length) {
      const title = bi(g.title, 80);
      result.data.groups.push(title ? { title, items } : { items });
    }
  }
  if (count > MAX_RECIPE_ITEMS) result.notices.push({ code: 'too_many', n: count });
  if (unknownUnits) result.notices.push({ code: 'units_unknown', n: unknownUnits });
  if (estimated.length) result.notices.push({ code: 'estimated', names: estimated });
  if (noWeight.length) result.notices.push({ code: 'no_weight', names: noWeight });
  if (!result.data.groups.length) return { ...result, problem: 'no_ingredients' };

  for (const s of Array.isArray(b.steps) ? b.steps.slice(0, MAX_RECIPE_STEPS) : []) {
    const text = isObj(s) ? bi(s, 2000) : bi(str(s, 2000), 2000);
    if (text) result.data.steps.push(text);
  }
  if (!result.data.steps.length) result.notices.push({ code: 'no_steps' });
  return result;
}
