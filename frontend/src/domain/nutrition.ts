/**
 * Nutrition of a recipe from its ingredients: grams per ingredient (amount + unit, portion weights of
 * the food, or the import's estimate), nutrients summed from per-100-g values, shown per portion and
 * per 100 g with the EU reference intakes. Foods come from the static catalog (USDA FoodData Central)
 * or are members' own (CustomFoods). Pure: tested in recipes.test.ts.
 */
import type { CustomFood, Ingredient, LText, RecipeData } from '../types';
import { normalize } from './places';

export const NUTRIENTS = ['kcal', 'protein', 'fat', 'satFat', 'monoFat', 'polyFat', 'carbs', 'sugars', 'fibre', 'salt', 'chol',
  'b12', 'iron', 'vitA', 'vitD', 'vitE', 'vitK', 'vitC', 'b1', 'b2', 'b3', 'b6', 'folate', 'calcium', 'magnesium', 'zinc',
  'potassium', 'phosphorus', 'selenium', 'ala', 'epa', 'dha', 'la'] as const;
export type NutrientKey = (typeof NUTRIENTS)[number];

export const NUTRIENT_UNITS: Record<NutrientKey, string> = {
  kcal: 'kcal', protein: 'g', fat: 'g', satFat: 'g', monoFat: 'g', polyFat: 'g', carbs: 'g', sugars: 'g', fibre: 'g', salt: 'g',
  chol: 'mg', b12: 'µg', iron: 'mg', vitA: 'µg', vitD: 'µg', vitE: 'mg', vitK: 'µg', vitC: 'mg', b1: 'mg', b2: 'mg', b3: 'mg',
  b6: 'mg', folate: 'µg', calcium: 'mg', magnesium: 'mg', zinc: 'mg', potassium: 'mg', phosphorus: 'mg', selenium: 'µg',
  ala: 'g', epa: 'g', dha: 'g', la: 'g',
};

/** EU reference intakes for an average adult (Regulation (EU) No 1169/2011, Annex XIII). */
export const REFERENCE_INTAKE: Partial<Record<NutrientKey, number>> = {
  kcal: 2000, fat: 70, satFat: 20, carbs: 260, sugars: 90, protein: 50, salt: 6,
  b12: 2.5, iron: 14, vitA: 800, vitD: 5, vitE: 12, vitK: 75, vitC: 80, b1: 1.1, b2: 1.4, b3: 16, b6: 1.4, folate: 200,
  calcium: 800, magnesium: 375, zinc: 10, potassium: 2000, phosphorus: 700, selenium: 55,
};

/** Units whose weight comes from the food's portion weights. */
export const PORTION_UNITS = ['piece', 'clove', 'slice', 'can', 'bunch', 'stalk', 'leaf', 'sprig', 'cup', 'tbsp', 'tsp', 'pack'] as const;

/** The catalog file (frontend/public/nutrition/foods.json, built by tools/build-nutrition.mjs). */
export interface CatalogFile {
  version: number;
  source: string;
  keys: string[];
  foods: { id: string; en: string; de: string; syn?: string[]; d: string; n: (number | null)[]; u?: Record<string, number>; gml?: number; g?: number }[];
}

/** A food from the catalog or a member's own, in one shape. */
export interface Food {
  id: string;
  name: { de: string; en: string };
  syn: string[];
  /** Diet letters (see CustomFood.diet). */
  diet: string;
  per100: Partial<Record<NutrientKey, number>>;
  portions: Record<string, number>;
  gml?: number;
  /** USDA food category (catalog foods only): see aisleOf(). */
  group?: number;
  custom: boolean;
  /** Normalised names for matching. */
  terms: string[];
}

function termsOf(names: string[]): string[] {
  return names.map((n) => normalize(n).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export function foodsFromCatalog(file: CatalogFile): Food[] {
  const idx = file.keys.map((k) => (NUTRIENTS as readonly string[]).indexOf(k));
  return file.foods.map((f) => {
    const per100: Partial<Record<NutrientKey, number>> = {};
    f.n.forEach((v, i) => {
      if (v != null && idx[i] !== -1) per100[NUTRIENTS[idx[i]]] = v;
    });
    const syn = f.syn ?? [];
    return {
      id: f.id,
      name: { de: f.de, en: f.en },
      syn,
      diet: f.d ?? '',
      per100,
      portions: f.u ?? {},
      gml: f.gml,
      ...(f.g ? { group: f.g } : {}),
      custom: false,
      terms: termsOf([f.en, f.de, ...syn]),
    };
  });
}

export function foodFromCustom(c: CustomFood): Food {
  const name = typeof c.name === 'string' ? { de: c.name, en: c.name } : { de: c.name.de || c.name.en || '', en: c.name.en || c.name.de || '' };
  const per100: Partial<Record<NutrientKey, number>> = {};
  for (const k of NUTRIENTS) {
    const v = c.nutrients?.[k];
    if (typeof v === 'number') per100[k] = v;
  }
  return { id: c.id, name, syn: [], diet: c.diet ?? '', per100, portions: c.portions ?? {}, gml: c.gml, custom: true, terms: termsOf([name.de, name.en]) };
}

/* ---------- grams ---------- */

const ML: Partial<Record<string, number>> = { ml: 1, l: 1000, tsp: 5, tbsp: 15, cup: 240 };

/**
 * Grams of an ingredient for the whole recipe, or null when it can't be told:
 * g/kg directly; ml/l and spoons/cups by the food's density (or its own spoon/cup weights);
 * pieces, cloves, slices… by the food's portion weights; otherwise the import's estimate.
 */
export function gramsOf(item: Ingredient, food: Food | undefined): number | null {
  const a = item.amount;
  const fallback = item.grams && item.grams > 0 ? item.grams : null;
  if (a == null || !(a > 0)) return fallback;
  switch (item.unit) {
    case 'g':
      return a;
    case 'kg':
      return a * 1000;
    case 'pinch':
      return a * 0.4;
    case undefined: {
      const piece = food?.portions.piece;
      return piece ? a * piece : fallback;
    }
  }
  const portion = food?.portions[item.unit];
  if (portion) return a * portion;
  const ml = ML[item.unit];
  if (ml) return a * ml * (food?.gml ?? 1);
  return fallback;
}

/* ---------- totals ---------- */

export interface NutritionResult {
  /** Per portion and per 100 g; null for a nutrient nobody has a value for. */
  perPortion: Partial<Record<NutrientKey, number>>;
  per100g: Partial<Record<NutrientKey, number>>;
  /** Share of the counted weight that has a value for each nutrient (1 = all). */
  coverage: Partial<Record<NutrientKey, number>>;
  grams: number;
  gramsPerPortion: number;
  /** Ingredients left out: no food matched, or no weight. */
  unmatched: Ingredient[];
  noAmount: Ingredient[];
  counted: number;
  total: number;
}

export function recipeNutrition(data: RecipeData, foodById: (id: string) => Food | undefined): NutritionResult {
  const items = data.groups.flatMap((g) => g.items);
  const sum: Partial<Record<NutrientKey, number>> = {};
  const covered: Partial<Record<NutrientKey, number>> = {};
  const unmatched: Ingredient[] = [];
  const noAmount: Ingredient[] = [];
  let grams = 0;
  let counted = 0;
  for (const item of items) {
    const food = item.food ? foodById(item.food) : undefined;
    if (!food) {
      unmatched.push(item);
      continue;
    }
    const g = gramsOf(item, food);
    if (g == null) {
      noAmount.push(item);
      continue;
    }
    counted++;
    grams += g;
    for (const k of NUTRIENTS) {
      const v = food.per100[k];
      if (v == null) continue;
      sum[k] = (sum[k] ?? 0) + (v * g) / 100;
      covered[k] = (covered[k] ?? 0) + g;
    }
  }
  const servings = Math.max(1, data.servings || 1);
  const perPortion: Partial<Record<NutrientKey, number>> = {};
  const per100g: Partial<Record<NutrientKey, number>> = {};
  const coverage: Partial<Record<NutrientKey, number>> = {};
  for (const k of NUTRIENTS) {
    if (sum[k] == null) continue;
    perPortion[k] = sum[k]! / servings;
    if (grams > 0) per100g[k] = (sum[k]! / grams) * 100;
    coverage[k] = grams > 0 ? (covered[k] ?? 0) / grams : 0;
  }
  return { perPortion, per100g, coverage, grams, gramsPerPortion: grams / servings, unmatched, noAmount, counted, total: items.length };
}

/** % of the reference intake, or null if there is none. */
export function percentOfIntake(key: NutrientKey, value: number): number | null {
  const ri = REFERENCE_INTAKE[key];
  return ri ? (value / ri) * 100 : null;
}

/** Rounds for display: 3 significant digits up to 100, whole numbers above. */
export function roundNutrient(v: number): number {
  if (v === 0) return 0;
  if (Math.abs(v) >= 100) return Math.round(v);
  if (Math.abs(v) >= 10) return Math.round(v * 10) / 10;
  if (Math.abs(v) >= 1) return Math.round(v * 100) / 100;
  return Number(v.toPrecision(2));
}

/* ---------- matching ingredient names to foods ---------- */

const STOP = new Set(['of', 'and', 'or', 'the', 'a', 'fresh', 'raw', 'und', 'oder', 'frisch', 'frische', 'frischer', 'roh', 'g', 'ml']);

function tokens(s: string): string[] {
  return normalize(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
}

/** Same word, allowing plural and inflection endings ("onions" ~ "onion", "Zwiebeln" ~ "Zwiebel"). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 4 && l.startsWith(s) && l.length - s.length <= 3;
}

/** 0–100: how well a name fits one of the food's names (all words found, few extra words). */
function score(query: string[], food: Food): number {
  let best = 0;
  for (const term of food.terms) {
    const words = term.split(' ').filter((w) => w.length > 1 && !STOP.has(w));
    if (!words.length) continue;
    const found = query.filter((q) => words.some((w) => sameWord(q, w))).length;
    if (!found) continue;
    const used = words.filter((w) => query.some((q) => sameWord(q, w))).length;
    // all query words found and the name has few other words → high
    let s = (found / query.length) * 70 + (used / words.length) * 30;
    if (sameWord(query[0], words[0]) || sameWord(query[query.length - 1], words[0])) s += 5; // head word ("Tofu, firm")
    if (found === query.length && used === words.length) s = 100;
    // every word of the food's name is there and the last query word (the noun in English: "red onion") is one of them
    else if (used === words.length && words.some((w) => sameWord(query[query.length - 1], w))) s = Math.max(s, 80);
    best = Math.max(best, s);
  }
  return Math.min(100, best);
}

/** Foods for a name, best first (members' foods first on a tie). */
export function searchFoods(name: string, foods: Food[], limit = 8): { food: Food; score: number }[] {
  const q = tokens(name);
  if (!q.length) return [];
  const out: { food: Food; score: number }[] = [];
  for (const food of foods) {
    const s = score(q, food);
    if (s >= 40) out.push({ food, score: s });
  }
  out.sort((a, b) => b.score - a.score || Number(b.food.custom) - Number(a.food.custom) || a.food.name.en.length - b.food.name.en.length);
  return out.slice(0, limit);
}

/** The food an ingredient most likely is, if the match is good enough to take without asking. */
export function bestFood(names: (string | undefined)[], foods: Food[]): Food | undefined {
  let best: { food: Food; score: number } | undefined;
  for (const n of names) {
    if (!n) continue;
    const hit = searchFoods(n, foods, 1)[0];
    if (hit && (!best || hit.score > best.score)) best = hit;
  }
  return best && best.score >= 75 ? best.food : undefined;
}

export const foodName = (f: Food, lang: 'de' | 'en') => f.name[lang] || f.name.en;
export const ltBoth = (v: LText | undefined): string[] => (!v ? [] : typeof v === 'string' ? [v] : [v.en, v.de].filter((x): x is string => !!x));

/* ---------- a week of planned meals ---------- */

export interface DayNutrition {
  date: string;
  /** Planned meals that day, and those with nutrition (a recipe with at least one counted ingredient). */
  meals: number;
  counted: number;
  /** Sum of one portion of each counted meal (what one person eats of the plan). */
  perPerson: Partial<Record<NutrientKey, number>>;
}

export interface WeekNutrition {
  days: DayNutrition[];
  /** Per person and day, over the days with at least one counted meal. */
  avg: Partial<Record<NutrientKey, number>>;
  countedDays: number;
  meals: number;
  counted: number;
  /** Planned as free text (no recipe), or a recipe without nutrition. */
  uncounted: number;
  /** Counted meals that leave out some ingredients (no food or no weight). */
  partial: number;
}

/**
 * Nutrition per person for the planned meals of some days: one portion of each recipe meal (the
 * number of servings planned is for how many people, not how much one eats).
 */
export function weekNutrition(
  entries: { date: string; recipeId?: string }[],
  days: string[],
  nutritionOf: (recipeId: string) => NutritionResult | null,
): WeekNutrition {
  const cache = new Map<string, NutritionResult | null>();
  const of = (id: string) => {
    if (!cache.has(id)) cache.set(id, nutritionOf(id));
    return cache.get(id)!;
  };
  let meals = 0;
  let counted = 0;
  let partial = 0;
  const out: DayNutrition[] = days.map((date) => {
    const day: DayNutrition = { date, meals: 0, counted: 0, perPerson: {} };
    for (const e of entries) {
      if (e.date !== date) continue;
      day.meals++;
      const n = e.recipeId ? of(e.recipeId) : null;
      if (!n || !n.counted) continue;
      day.counted++;
      if (n.counted < n.total) partial++;
      for (const k of NUTRIENTS) {
        const v = n.perPortion[k];
        if (v != null) day.perPerson[k] = (day.perPerson[k] ?? 0) + v;
      }
    }
    meals += day.meals;
    counted += day.counted;
    return day;
  });
  const withData = out.filter((d) => d.counted > 0);
  const avg: Partial<Record<NutrientKey, number>> = {};
  for (const k of NUTRIENTS) {
    const vals = withData.map((d) => d.perPerson[k]).filter((v): v is number => v != null);
    if (vals.length) avg[k] = vals.reduce((a, b) => a + b, 0) / withData.length;
  }
  return { days: out, avg, countedDays: withData.length, meals, counted, uncounted: meals - counted, partial };
}

/**
 * Nutrients far from the reference intake in a daily average: high (> 120 %) for the ones to limit,
 * low (< 50 %) for protein, vitamins and minerals (energy and carbohydrates aren't goals).
 */
export function intakeFlags(avg: Partial<Record<NutrientKey, number>>): { low: { key: NutrientKey; pct: number }[]; high: { key: NutrientKey; pct: number }[] } {
  const LIMIT: NutrientKey[] = ['kcal', 'fat', 'satFat', 'sugars', 'salt'];
  const NOT_GOALS: NutrientKey[] = ['carbs'];
  const low: { key: NutrientKey; pct: number }[] = [];
  const high: { key: NutrientKey; pct: number }[] = [];
  for (const key of NUTRIENTS) {
    const v = avg[key];
    const pct = v == null ? null : percentOfIntake(key, v);
    if (pct == null) continue;
    if (LIMIT.includes(key)) {
      if (pct > 120) high.push({ key, pct });
    } else if (pct < 50 && !NOT_GOALS.includes(key)) low.push({ key, pct });
  }
  low.sort((a, b) => a.pct - b.pct);
  high.sort((a, b) => b.pct - a.pct);
  return { low, high };
}
