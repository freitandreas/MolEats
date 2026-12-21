import { CUISINES } from './labels';
import { formatHours, hoursText, parseHours } from './openingHours';
import { normalize } from './places';
import type { Place } from '../types';

/** What the add/edit form works with (all text, as typed). */
export interface PlaceDraft {
  name: string;
  cuisines: string[];
  cuisineDetail: string;
  address: string;
  postcode: string;
  city: string;
  country: string;
  lat: number | null;
  lng: number | null;
  osmId: string;
  website: string;
  phone: string;
  tags: string[];
  priceLevel: number | null;
  note: string;
  /** Notes on the opening hours. */
  hours: string;
  /** The opening hours as typed ("Di–So 11–22; Mo geschlossen"); saved in the stored form. */
  openingHours: string;
}

/** How the form writes opening hours (ui/openingHours.tsx hoursWords). */
export type HoursWords = Parameters<typeof hoursText>[1];

export const emptyDraft = (): PlaceDraft => ({
  name: '', cuisines: [], cuisineDetail: '', address: '', postcode: '', city: '', country: '',
  lat: null, lng: null, osmId: '', website: '', phone: '', tags: [], priceLevel: null, note: '', hours: '', openingHours: '',
});

/** A Photon (OpenStreetMap search) result. */
export interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    town?: string;
    village?: string;
    district?: string;
    locality?: string;
    county?: string;
    state?: string;
    country?: string;
    countrycode?: string;
  };
}

export function photonToDraft(f: PhotonFeature, base: PlaceDraft = emptyDraft()): PlaceDraft {
  const p = f.properties;
  const [lng, lat] = f.geometry.coordinates;
  return {
    ...base,
    name: p.name ?? base.name,
    address: [p.street, p.housenumber].filter(Boolean).join(' ') || base.address,
    postcode: p.postcode ?? base.postcode,
    city: p.city ?? p.town ?? p.village ?? p.county ?? base.city,
    country: (p.countrycode ?? base.country).toUpperCase(),
    lat,
    lng,
    osmId: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : base.osmId,
  };
}

/** OSM cuisine values that mean one of our cuisines. */
const CUISINE_ALIASES: Record<string, string> = {
  pizza: 'italian', pasta: 'italian', sushi: 'japanese', ramen: 'japanese', udon: 'japanese', kebab: 'turkish',
  doner: 'turkish', burger: 'burger', sandwich: 'sandwich', dumpling: 'chinese', noodle: 'asian', hot_pot: 'chinese',
  pho: 'vietnamese', tapas: 'spanish', falafel: 'middle_eastern', hummus: 'middle_eastern', crepe: 'french',
  regional: '', coffee_shop: 'cafe', cake: 'cafe', ice_cream: 'ice_cream', curry: 'indian', bbq: 'barbecue',
  steak_house: 'steak', fish: 'seafood', georgian: 'georgian', heuriger: 'austrian', viennese: 'viennese',
};

/** Our cuisine key for an OSM or free-text cuisine value: a key, '' (known but too vague), or undefined (unknown). */
export function cuisineKey(raw: string): string | undefined {
  const v = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!v) return '';
  if (CUISINES[v]) return v;
  const alias = CUISINE_ALIASES[v];
  return alias === '' || (alias && CUISINES[alias]) ? alias : undefined;
}

/** OSM extra tags (from Nominatim) → our cuisines, detail text, tags, website, phone and opening hours. */
export function applyOsmTags(draft: PlaceDraft, tags: Record<string, string>, words?: HoursWords): PlaceDraft {
  const next = { ...draft, cuisines: [...draft.cuisines], tags: [...draft.tags] };
  const rest: string[] = [];
  for (const raw of (tags.cuisine ?? '').split(';')) {
    const v = raw.trim().toLowerCase().replace(/\s+/g, '_');
    if (!v) continue;
    const key = cuisineKey(v);
    if (key) {
      if (!next.cuisines.includes(key)) next.cuisines.push(key);
    } else if (key !== '') {
      rest.push(v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));
    }
  }
  if (!next.cuisineDetail && rest.length) next.cuisineDetail = rest.join(', ').slice(0, 80);
  next.cuisines = next.cuisines.slice(0, 6);
  const website = tags.website || tags['contact:website'] || '';
  if (!next.website && /^https?:\/\//i.test(website)) next.website = website.slice(0, 300);
  const phone = (tags.phone || tags['contact:phone'] || '').split(';')[0].trim();
  if (!next.phone && /^[+0-9 ()/.-]{3,40}$/.test(phone)) next.phone = phone;
  const week = next.openingHours.trim() ? null : parseHours(tags.opening_hours);
  if (week) next.openingHours = words ? hoursText(week, words) : formatHours(week);
  const add = (tag: string) => {
    if (!next.tags.includes(tag)) next.tags.push(tag);
  };
  const noCards = ['payment:cards', 'payment:credit_cards', 'payment:debit_cards'].some((k) => tags[k] === 'no') &&
    !['payment:cards', 'payment:credit_cards', 'payment:debit_cards'].some((k) => tags[k] === 'yes');
  if (tags['payment:cash'] === 'yes' && noCards) add('cash_only');
  if (tags.takeaway === 'yes' || tags.takeaway === 'only') add('takeaway');
  if (tags.reservation === 'required' || tags.reservation === 'recommended') add('book_ahead');
  if (tags.reservation === 'no') add('no_reservations');
  return next;
}

/** A place already in MolEats that is the same: same OSM object, or same name within 150 m (as the server checks). */
export function findExisting(places: Place[], d: { name: string; osmId?: string; lat: number | null; lng: number | null }, exceptId?: string): Place | null {
  const name = simpleName(d.name);
  for (const p of places) {
    if (p.id === exceptId) continue;
    if (d.osmId && p.osmId === d.osmId) return p;
    if (name && simpleName(p.name) === name && d.lat != null && d.lng != null && p.lat != null && p.lng != null) {
      if (metres({ lat: d.lat, lng: d.lng }, { lat: p.lat, lng: p.lng }) < 150) return p;
    }
  }
  return null;
}

const simpleName = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, ' ').trim();

export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** The draft of an existing place (edit form); texts in the reader's language. */
export function placeToDraft(p: Place, noteText: string, hoursNote = '', openingText = ''): PlaceDraft {
  return {
    name: p.name ?? '', cuisines: p.cuisines ?? [], cuisineDetail: p.cuisineDetail ?? '', address: p.address ?? '',
    postcode: p.postcode != null ? String(p.postcode) : '', city: p.city ?? '', country: p.country ?? '',
    lat: p.lat ?? null, lng: p.lng ?? null, osmId: p.osmId ?? '', website: p.website ?? '', phone: p.phone ?? '',
    tags: p.tags ?? [], priceLevel: p.priceLevel ?? null, note: noteText, hours: hoursNote, openingHours: openingText,
  };
}
