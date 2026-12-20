/**
 * Recipes: the current version of each recipe, ratings, variations, search, amounts and diet flags.
 * Pure (no browser APIs): tested in recipes.test.ts.
 */
import { DIETS, type Diet, type DietFlag, type Ingredient, type Lang, type LText, type Rating, type Recipe, type RecipeData, type RecipeVersion, type Unit } from '../types';
import { normalize } from './places';
import { summarizeRatings, type RatingSummary } from './scores';

export interface RecipeInfo {
  recipe: Recipe;
  /** Content of the current version (null while its version row hasn't arrived). */
  data: RecipeData | null;
  /** All versions, oldest first. */
  versions: RecipeVersion[];
  rating: RatingSummary;
  /** Live recipes made from this one. */
  variations: Recipe[];
  /** Total time in minutes (prep + cook), null if unknown. */
  minutes: number | null;
  /** Lower-case, accent-free text in both languages for search. */
  haystack: string;
}

/** Text in the UI language, else the other one (same rule as i18n lt, but pure). */
export function textIn(v: LText | undefined | null, lang: Lang): string {
  if (!v) return '';
  if (typeof v === 'string') return v;
  return v[lang] || v[lang === 'de' ? 'en' : 'de'] || '';
}

export function buildRecipeInfos(input: { recipes: Recipe[]; versions: RecipeVersion[]; ratings: Rating[] }): RecipeInfo[] {
  const versionsOf = new Map<string, RecipeVersion[]>();
  for (const v of input.versions) {
    if (v.deleted || !v.data) continue;
    const list = versionsOf.get(v.recipeId);
    if (list) list.push(v);
    else versionsOf.set(v.recipeId, [v]);
  }
  const ratingsOf = new Map<string, Rating[]>();
  for (const r of input.ratings) {
    if (r.targetType !== 'recipe' || r.deleted) continue;
    const list = ratingsOf.get(r.targetId);
    if (list) list.push(r);
    else ratingsOf.set(r.targetId, [r]);
  }
  const live = input.recipes.filter((r) => !r.deleted && r.title);
  const variationsOf = new Map<string, Recipe[]>();
  for (const r of live) {
    if (!r.parentId) continue;
    const list = variationsOf.get(r.parentId);
    if (list) list.push(r);
    else variationsOf.set(r.parentId, [r]);
  }
  return live.map((recipe) => {
    const versions = (versionsOf.get(recipe.id) ?? []).sort((a, b) => a.version - b.version);
    const current = versions.find((v) => v.version === recipe.version) ?? versions[versions.length - 1];
    const data = current?.data ?? null;
    const prep = data?.prepMin ?? recipe.prepMin;
    const cook = data?.cookMin ?? recipe.cookMin;
    const minutes = prep == null && cook == null ? null : (prep ?? 0) + (cook ?? 0);
    return {
      recipe,
      data,
      versions,
      rating: summarizeRatings(ratingsOf.get(recipe.id) ?? []),
      variations: variationsOf.get(recipe.id) ?? [],
      minutes,
      haystack: haystackOf(recipe, data),
    };
  });
}

function both(v: LText | undefined): string {
  if (!v) return '';
  return typeof v === 'string' ? v : `${v.de ?? ''} ${v.en ?? ''}`;
}

function haystackOf(r: Recipe, data: RecipeData | null): string {
  const parts = [both(r.title), both(r.description), r.conceptKey ?? '', ...(r.cuisines ?? []), ...(r.tags ?? [])];
  for (const g of data?.groups ?? []) for (const i of g.items) parts.push(both(i.name), i.wiki ?? '');
  return normalize(parts.join(' '));
}

/** Every word of the query appears in the recipe (titles, ingredients, cuisine, dish concept). */
export function recipeMatches(info: RecipeInfo, query: string): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return words.every((w) => info.haystack.includes(w));
}

export interface RecipeFilters {
  diets: Diet[];
  course: string;
  quick: boolean;
  saved: boolean;
}

export const emptyRecipeFilters = (): RecipeFilters => ({ diets: [], course: '', quick: false, saved: false });
export const QUICK_MINUTES = 30;

export function matchesRecipeFilters(info: RecipeInfo, f: RecipeFilters, saved?: Set<string>): boolean {
  const r = info.recipe;
  if (f.course && r.course !== f.course) return false;
  if (f.quick && (info.minutes == null || info.minutes > QUICK_MINUTES)) return false;
  if (f.saved && !saved?.has(`recipe:${r.id}`)) return false;
  return f.diets.every((d) => r.diet?.[d] === 'yes' || r.diet?.[d] === 'on_request');
}

/** Best rated first (by average, then number of ratings), unrated by newest. */
export function sortRecipes(infos: RecipeInfo[]): RecipeInfo[] {
  return infos.slice().sort((a, b) => {
    const ra = a.rating.overall ?? 0;
    const rb = b.rating.overall ?? 0;
    if (ra !== rb) return rb - ra;
    if (a.rating.count !== b.rating.count) return b.rating.count - a.rating.count;
    return (b.recipe.createdAt ?? '').localeCompare(a.recipe.createdAt ?? '');
  });
}

/* ---------- amounts ---------- */

/** Scales an amount for another number of servings. */
export function scaled(amount: number | undefined, from: number, to: number): number | undefined {
  if (amount == null) return undefined;
  if (!from || from === to) return amount;
  return (amount * to) / from;
}

const FRACTIONS: [number, string][] = [[0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾']];

/** "1½", "250", "0.3"; kitchen fractions for spoons, cups and pieces, plain numbers for weights. */
export function formatAmount(n: number, unit: Unit | undefined, lang: Lang): string {
  const decimal = (x: number, digits: number) =>
    x.toLocaleString(lang === 'de' ? 'de-AT' : 'en-GB', { maximumFractionDigits: digits });
  if (unit === 'g' || unit === 'ml') return decimal(n >= 100 ? Math.round(n / 5) * 5 : n >= 10 ? Math.round(n) : n, 1);
  if (unit === 'kg' || unit === 'l') return decimal(n, 2);
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  if (rest < 0.06) return String(whole || decimal(n, 2));
  const frac = FRACTIONS.find(([v]) => Math.abs(v - rest) < 0.04);
  if (frac) return whole ? `${whole}${frac[1]}` : frac[1];
  if (rest > 0.94) return String(whole + 1);
  return decimal(n, 1);
}

/* ---------- diet flags from the ingredients' foods ---------- */

const DIET_LETTER: Record<Diet, string> = { vegan: 'V', vegetarian: 'E', gluten_free: 'G', lactose_free: 'L', halal: 'H' };

/**
 * Flags per diet from the foods matched to the ingredients (diet letters, see CustomFood.diet):
 * a food without the letter → "no"; any unmatched ingredient → "unknown"; a lower-case letter
 * (with a suitable product, e.g. halal meat) → "on_request"; otherwise "yes".
 */
export function dietFromFoods(items: Ingredient[], dietOf: (foodId: string) => string | undefined): Record<Diet, DietFlag> {
  const out = {} as Record<Diet, DietFlag>;
  for (const diet of DIETS) {
    const letter = DIET_LETTER[diet];
    let flag: DietFlag = items.length ? 'yes' : 'unknown';
    let unknown = false;
    for (const item of items) {
      const d = item.food ? dietOf(item.food) : undefined;
      if (d === undefined) {
        unknown = true;
        continue;
      }
      if (d.includes(letter)) continue;
      if (d.includes(letter.toLowerCase())) flag = 'on_request';
      else {
        flag = 'no';
        break;
      }
    }
    out[diet] = flag === 'no' ? 'no' : unknown ? 'unknown' : flag;
  }
  return out;
}

export const allItems = (data: RecipeData | null | undefined): Ingredient[] => (data?.groups ?? []).flatMap((g) => g.items);
