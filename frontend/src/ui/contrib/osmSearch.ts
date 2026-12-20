import type { PhotonFeature } from '../../domain/osm';

/**
 * OpenStreetMap lookups for adding restaurants, straight from the browser (no Apps Script round trip):
 * - Photon (komoot) for search-as-you-type and for the address of a dropped pin,
 * - Nominatim for the extra tags of the chosen place (cuisine, website, phone, payment).
 * Only the typed text and a map position are sent; nothing about the member.
 */
const PHOTON = 'https://photon.komoot.io';
const NOMINATIM = 'https://nominatim.openstreetmap.org';

/** Places that serve food or drinks. Photon treats several osm_tag filters as "any of". */
const FOOD_TAGS = [
  'amenity:restaurant',
  'amenity:cafe',
  'amenity:fast_food',
  'amenity:bar',
  'amenity:pub',
  'amenity:biergarten',
  'amenity:food_court',
  'amenity:ice_cream',
  'shop:bakery',
  'shop:pastry',
  'shop:deli',
];

async function getJson<T>(url: string, signal?: AbortSignal, timeoutMs = 8000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const abort = () => ctrl.abort();
  signal?.addEventListener('abort', abort);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** Restaurants matching the text, nearest to `near` first (worldwide). Local names (lang=default). */
export async function searchPlaces(query: string, near: { lat: number; lng: number } | null, signal?: AbortSignal): Promise<PhotonFeature[]> {
  const q = new URLSearchParams({ q: query, limit: '10', lang: 'default' });
  for (const tag of FOOD_TAGS) q.append('osm_tag', tag);
  if (near) {
    q.set('lat', near.lat.toFixed(4));
    q.set('lon', near.lng.toFixed(4));
  }
  const data = await getJson<{ features?: PhotonFeature[] }>(`${PHOTON}/api/?${q}`, signal);
  return (data.features ?? []).filter((f) => f.properties?.name && f.geometry?.coordinates?.length === 2);
}

/** Position of an address (any kind of place), nearest to `near` first. */
export async function geocodeAddress(query: string, near: { lat: number; lng: number } | null, signal?: AbortSignal): Promise<PhotonFeature | null> {
  const q = new URLSearchParams({ q: query, limit: '1', lang: 'default' });
  if (near) {
    q.set('lat', near.lat.toFixed(4));
    q.set('lon', near.lng.toFixed(4));
  }
  const data = await getJson<{ features?: PhotonFeature[] }>(`${PHOTON}/api/?${q}`, signal);
  const f = data.features?.[0];
  return f && f.geometry?.coordinates?.length === 2 ? f : null;
}

/** Address of a map position (for a place entered by hand). */
export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal): Promise<PhotonFeature | null> {
  const q = new URLSearchParams({ lat: lat.toFixed(6), lon: lng.toFixed(6), lang: 'default', limit: '1' });
  const data = await getJson<{ features?: PhotonFeature[] }>(`${PHOTON}/reverse?${q}`, signal);
  return data.features?.[0] ?? null;
}

/** OSM tags of one place ("N123", "W456"), e.g. cuisine, website, phone, payment:cash. Empty on failure. */
export async function osmTags(osmId: string, signal?: AbortSignal): Promise<Record<string, string>> {
  if (!/^[NWR]\d{1,15}$/.test(osmId)) return {};
  try {
    const q = new URLSearchParams({ osm_ids: osmId, format: 'json', extratags: '1', addressdetails: '0' });
    const data = await getJson<{ extratags?: Record<string, string> }[]>(`${NOMINATIM}/lookup?${q}`, signal, 5000);
    const tags = data[0]?.extratags;
    return tags && typeof tags === 'object' ? tags : {};
  } catch {
    return {}; // the form still works without them
  }
}
