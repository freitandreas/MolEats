import { DIETS, type Diet, type Dish, type Menu, type Place, type Rating } from '../types';
import { DEFAULT_COUNTRY, cityKey, countryName } from './geo';
import { CUISINES, DISTRICTS, TAGS, districtOf } from './labels';
import { timeZoneOf, weekOf, type Week } from './openingHours';
import { dietInfo, summarizeRatings, type DietInfo, type RatingSummary } from './scores';

/** Everything the list, map, filters and detail page need about a place, computed once per data change. */
export interface PlaceInfo {
  place: Place;
  /** Vienna district (1–23) or null elsewhere. */
  district: number | null;
  country: string;
  /** "AT|Wien" – groups places by city for the filter. */
  city: string;
  rating: RatingSummary;
  diets: Record<Diet, DietInfo>;
  menu: Menu | null;
  dishes: Dish[];
  /** Regular opening hours, null when not known. */
  opening: Week | null;
  /** The place's time zone (undefined: the device's). */
  timeZone?: string;
  /** Lower-case, accent-free text in both languages for search. */
  haystack: string;
}

export function normalize(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').toLowerCase();
}

export function buildPlaceInfos(input: { places: Place[]; menus: Menu[]; dishes: Dish[]; ratings: Rating[] }): PlaceInfo[] {
  const menusById = new Map(input.menus.map((m) => [m.id, m]));
  const dishesByMenu = new Map<string, Dish[]>();
  for (const d of input.dishes) {
    const list = dishesByMenu.get(d.menuId);
    if (list) list.push(d);
    else dishesByMenu.set(d.menuId, [d]);
  }
  const ratingsByPlace = new Map<string, Rating[]>();
  for (const r of input.ratings) {
    if (r.targetType !== 'place') continue;
    const list = ratingsByPlace.get(r.targetId);
    if (list) list.push(r);
    else ratingsByPlace.set(r.targetId, [r]);
  }

  return input.places.map((place) => {
    const menu = (place.currentMenuId && menusById.get(place.currentMenuId)) || null;
    const dishes = menu ? (dishesByMenu.get(menu.id) ?? []) : [];
    const rating = summarizeRatings(ratingsByPlace.get(place.id) ?? []);
    const diets = {} as Record<Diet, DietInfo>;
    for (const d of DIETS) diets[d] = dietInfo({ dishes, members: rating.diets[d], estimate: place.dietEstimate?.[d] }, d);
    const country = (place.country || DEFAULT_COUNTRY).toUpperCase();
    const district = districtOf(place.postcode, country, place.city);
    const words = [
      place.name,
      place.city ?? '',
      countryName(country, 'en'),
      countryName(country, 'de'),
      place.cuisineDetail ?? '',
      place.address ?? '',
      String(place.postcode ?? ''),
      district ? DISTRICTS[district] : '',
      ...(place.cuisines ?? []).flatMap((c) => [c, CUISINES[c]?.en ?? '', CUISINES[c]?.de ?? '']),
      ...(place.tags ?? []).flatMap((tag) => [TAGS[tag]?.en ?? '', TAGS[tag]?.de ?? '']),
      ...(typeof place.note === 'string' ? [place.note] : Object.values(place.note ?? {})),
      ...dishes.flatMap((d) => [d.nameOrig ?? '', d.conceptKey ?? '', ...(typeof d.name === 'string' ? [d.name] : Object.values(d.name ?? {}))]),
    ];
    const city = cityKey(country, place.city);
    const opening = weekOf(place.openingHours, place.hours);
    return { place, district, country, city, rating, diets, menu, dishes, opening, timeZone: timeZoneOf(country), haystack: normalize(words.join(' \u0001 ')) };
  });
}
