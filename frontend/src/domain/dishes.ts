import type { Course, Diet, DietFlag, Dish, Lang, Names, Rating } from '../types';
import { normalize } from './places';

/** How ratings, comments and photos address a dish: "<placeId>.<key>" (same across menu versions). */
export const dishRef = (d: Pick<Dish, 'placeId' | 'key' | 'id'>) => `${d.placeId}.${d.key ?? d.id}`;

export const COURSE_ORDER: Course[] = ['starter', 'main', 'side', 'dessert', 'drink'];

/** Picks a name in the UI language: German or English, else the original. */
export function pickName(n: Names | string | undefined, lang: Lang): string {
  if (!n) return '';
  if (typeof n === 'string') return n;
  return n[lang] || n[lang === 'de' ? 'en' : 'de'] || n.orig || '';
}

export interface MenuSection {
  title: string;
  dishes: Dish[];
}

/** Dishes grouped by menu section, in menu order (sheet order = import order). */
export function menuSections(dishes: Dish[], lang: Lang): MenuSection[] {
  const sorted = [...dishes].sort((a, b) => dishIndex(a) - dishIndex(b));
  const out: MenuSection[] = [];
  const byTitle = new Map<string, MenuSection>();
  for (const d of sorted) {
    const title = pickName(d.section, lang);
    let sec = byTitle.get(title);
    if (!sec) {
      sec = { title, dishes: [] };
      byTitle.set(title, sec);
      out.push(sec);
    }
    sec.dishes.push(d);
  }
  return out;
}

/** Row ids end in "-<index in base 36>" (see backend Menus.js). */
function dishIndex(d: Dish): number {
  const m = /-([0-9a-z]+)$/.exec(d.id);
  return m ? parseInt(m[1], 36) : 0;
}

/** Fits a diet: 'yes' or 'on_request'. */
export const fitsDiet = (d: Dish, diet: Diet) => d.diet?.[diet] === 'yes' || d.diet?.[diet] === 'on_request';
export const dietFlag = (d: Dish, diet: Diet): DietFlag => d.diet?.[diet] ?? 'unknown';

export interface DishScore {
  avg: number;
  count: number;
}

/** Average member rating per dish reference. */
export function dishScores(ratings: Rating[]): Map<string, DishScore> {
  const acc = new Map<string, { sum: number; count: number }>();
  for (const r of ratings) {
    if (r.targetType !== 'dish' || !(r.overall >= 1 && r.overall <= 5)) continue;
    const a = acc.get(r.targetId) ?? { sum: 0, count: 0 };
    a.sum += r.overall;
    a.count++;
    acc.set(r.targetId, a);
  }
  return new Map([...acc].map(([k, a]) => [k, { avg: a.sum / a.count, count: a.count }]));
}

/** Dishes members rate 4★ or better, best first. */
export function recommended(dishes: Dish[], scores: Map<string, DishScore>): Dish[] {
  return dishes
    .filter((d) => (scores.get(dishRef(d))?.avg ?? 0) >= 4)
    .sort((a, b) => scores.get(dishRef(b))!.avg - scores.get(dishRef(a))!.avg || scores.get(dishRef(b))!.count - scores.get(dishRef(a))!.count);
}

const priceFormats = new Map<string, Intl.NumberFormat>();
/** "14,50 €" / "€14.50" / "¥980" in the UI language. */
export function formatPrice(price: number | undefined, currency: string | undefined, lang: Lang): string {
  if (price == null || !Number.isFinite(price)) return '';
  const cur = (currency || 'EUR').toUpperCase();
  const key = `${lang}|${cur}`;
  let f = priceFormats.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(lang === 'de' ? 'de-AT' : 'en-GB', { style: 'currency', currency: cur });
    } catch {
      f = new Intl.NumberFormat(lang === 'de' ? 'de-AT' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    priceFormats.set(key, f);
  }
  return f.format(price);
}

/**
 * Dishes a search found (all words in the dish's names), for the card of a place whose own name
 * does not match – so "mapo" shows why a restaurant is listed.
 */
export function dishHits(placeName: string, dishes: Dish[], query: string, max = 3): Dish[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length || !dishes.length) return [];
  const name = normalize(placeName);
  if (words.every((w) => name.includes(w))) return [];
  const text = (d: Dish) => normalize([d.nameOrig ?? '', d.conceptKey ?? '', ...(typeof d.name === 'string' ? [d.name] : Object.values(d.name ?? {}))].join(' '));
  return dishes.filter((d) => {
    const t = text(d);
    return words.every((w) => t.includes(w));
  }).slice(0, max);
}
