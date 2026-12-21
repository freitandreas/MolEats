import type { Diet } from '../types';
import { stateAt } from './openingHours';
import { normalize, type PlaceInfo } from './places';

export interface Filters {
  cuisines: string[];
  prices: number[];
  diets: Diet[];
  dietMin: number;
  minRating: number;
  /** City keys ("AT|Wien"). */
  cities: string[];
  /** Vienna districts (selecting one shows only places in those districts). */
  districts: number[];
  tags: string[];
  hasMenu: boolean;
  savedOnly: boolean;
  /** Only places open right now (places without known hours are left out). */
  openNow: boolean;
}

export const emptyFilters = (): Filters => ({
  cuisines: [],
  prices: [],
  diets: [],
  dietMin: 3,
  minRating: 0,
  cities: [],
  districts: [],
  tags: [],
  hasMenu: false,
  savedOnly: false,
  openNow: false,
});

export function activeFilterCount(f: Filters): number {
  return (
    (f.cuisines.length ? 1 : 0) +
    (f.prices.length ? 1 : 0) +
    (f.diets.length ? 1 : 0) +
    (f.minRating ? 1 : 0) +
    (f.cities.length ? 1 : 0) +
    (f.districts.length ? 1 : 0) +
    (f.tags.length ? 1 : 0) +
    (f.hasMenu ? 1 : 0) +
    (f.savedOnly ? 1 : 0) +
    (f.openNow ? 1 : 0)
  );
}

/** `saved`: the signed-in member's saved places ("place:<id>"); savedOnly is ignored without it. `now` for openNow. */
export function matchesFilters(info: PlaceInfo, f: Filters, saved?: Set<string>, now = new Date()): boolean {
  const p = info.place;
  if (f.savedOnly && saved && !saved.has(`place:${p.id}`)) return false;
  if (f.cities.length && !f.cities.includes(info.city)) return false;
  if (f.cuisines.length && !(p.cuisines ?? []).some((c) => f.cuisines.includes(c))) return false;
  if (f.prices.length && !f.prices.includes(p.priceLevel ?? 0)) return false;
  for (const d of f.diets) {
    const score = info.diets[d].combined;
    if (score === null || score < f.dietMin) return false;
  }
  if (f.minRating && (info.rating.overall === null || info.rating.overall < f.minRating)) return false;
  if (f.districts.length && (info.district === null || !f.districts.includes(info.district))) return false;
  if (f.tags.length && !f.tags.every((tag) => (p.tags ?? []).includes(tag))) return false;
  if (f.hasMenu && !info.menu) return false;
  if (f.openNow && !(info.opening && stateAt(info.opening, info.timeZone, now).open)) return false;
  return true;
}

/** Every word of the query must appear somewhere (name, cuisine, district, tags, note, dishes). */
export function matchesSearch(info: PlaceInfo, query: string): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return words.every((w) => info.haystack.includes(w));
}

export type SortMode = 'rating' | 'name' | 'distance';

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function sortInfos(infos: PlaceInfo[], mode: SortMode, here: { lat: number; lng: number } | null, locale: string) {
  const byName = (a: PlaceInfo, b: PlaceInfo) => a.place.name.localeCompare(b.place.name, locale);
  const list = [...infos];
  if (mode === 'distance' && here) {
    const dist = (i: PlaceInfo) => (i.place.lat != null && i.place.lng != null ? distanceKm(here, { lat: i.place.lat, lng: i.place.lng }) : Infinity);
    return list.sort((a, b) => dist(a) - dist(b));
  }
  if (mode === 'rating') {
    return list.sort((a, b) => (b.rating.overall ?? -1) - (a.rating.overall ?? -1) || b.rating.count - a.rating.count || byName(a, b));
  }
  return list.sort(byName);
}
