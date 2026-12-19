import { DIETS, type Diet, type Dish, type Rating } from '../types';

/* ---------- member ratings ---------- */

export interface Avg {
  avg: number;
  count: number;
}

export interface RatingSummary {
  count: number;
  overall: number | null;
  details: Record<string, Avg>;
  diets: Partial<Record<Diet, Avg>>;
}

const valid = (n: unknown): n is number => typeof n === 'number' && n >= 1 && n <= 5;

function average(values: number[]): Avg | null {
  if (!values.length) return null;
  return { avg: values.reduce((a, b) => a + b, 0) / values.length, count: values.length };
}

export function summarizeRatings(ratings: Rating[]): RatingSummary {
  const overall = average(ratings.map((r) => Number(r.overall)).filter(valid));
  const detailValues: Record<string, number[]> = {};
  const dietValues: Partial<Record<Diet, number[]>> = {};
  for (const r of ratings) {
    for (const [k, v] of Object.entries(r.details ?? {})) if (valid(v)) (detailValues[k] ??= []).push(v);
    for (const d of DIETS) {
      const v = r.diets?.[d];
      if (valid(v)) (dietValues[d] ??= []).push(v);
    }
  }
  const details: Record<string, Avg> = {};
  for (const [k, vs] of Object.entries(detailValues)) details[k] = average(vs)!;
  const diets: Partial<Record<Diet, Avg>> = {};
  for (const d of DIETS) if (dietValues[d]) diets[d] = average(dietValues[d]!)!;
  return { count: overall?.count ?? 0, overall: overall?.avg ?? null, details, diets };
}

/* ---------- diet statistics from a menu ---------- */

export interface CourseStat {
  yes: number;
  onRequest: number;
  total: number;
}

export interface MenuDietStats {
  mains: CourseStat;
  startersSides: CourseStat;
  desserts: CourseStat;
}

const emptyStat = (): CourseStat => ({ yes: 0, onRequest: 0, total: 0 });

/** Counts dishes fitting a diet per course group. Drinks are ignored. Null if the menu has no food. */
export function menuDietStats(dishes: Dish[], diet: Diet): MenuDietStats | null {
  const stats: MenuDietStats = { mains: emptyStat(), startersSides: emptyStat(), desserts: emptyStat() };
  let food = 0;
  for (const dish of dishes) {
    const course = dish.course ?? 'main';
    if (course === 'drink') continue;
    const group = course === 'dessert' ? stats.desserts : course === 'main' ? stats.mains : stats.startersSides;
    group.total++;
    food++;
    const flag = dish.diet?.[diet];
    if (flag === 'yes') group.yes++;
    else if (flag === 'on_request') group.onRequest++;
  }
  return food ? stats : null;
}

/** Weighted share (mains count double, "on request" half) → 1–5 stars. */
export function menuStars(stats: MenuDietStats): number {
  const score = (s: CourseStat) => s.yes + s.onRequest / 2;
  const weighted = 2 * score(stats.mains) + score(stats.startersSides) + score(stats.desserts);
  const total = 2 * stats.mains.total + stats.startersSides.total + stats.desserts.total;
  const share = total ? weighted / total : 0;
  if (share === 0) return 1;
  if (share < 0.1) return 2;
  if (share < 0.25) return 3;
  if (share < 0.5) return 4;
  return 5;
}

/* ---------- combined diet information for a place ---------- */

export interface DietInfo {
  menu?: { stars: number; stats: MenuDietStats };
  members?: Avg;
  estimate?: number;
  /** Used by filters and the map: average of menu and members, else whichever exists, else the estimate. */
  combined: number | null;
}

export function dietInfo(input: { dishes: Dish[]; members?: Avg; estimate?: number }, diet: Diet): DietInfo {
  const stats = input.dishes.length ? menuDietStats(input.dishes, diet) : null;
  const menu = stats ? { stars: menuStars(stats), stats } : undefined;
  const members = input.members;
  const estimate = valid(input.estimate) ? input.estimate : undefined;
  let combined: number | null = null;
  if (menu && members) combined = (menu.stars + members.avg) / 2;
  else if (menu) combined = menu.stars;
  else if (members) combined = members.avg;
  else if (estimate !== undefined) combined = estimate;
  return { menu, members, estimate, combined };
}
