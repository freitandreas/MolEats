// One-off: adds coordinates to data/seed/places.json using Photon (OpenStreetMap).
// Usage: node tools/geocode-seed.mjs [--force]
// Prefers the restaurant's own OSM entry (within 150 m of the address), else the address.
import { readFile, writeFile } from 'node:fs/promises';

const FILE = new URL('../data/seed/places.json', import.meta.url);
const PHOTON = 'https://photon.komoot.io/api/';
const VIENNA = { lat: 48.2082, lon: 16.3738 };
const force = process.argv.includes('--force');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function photon(params) {
  const url = new URL(PHOTON);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: { 'User-Agent': 'seed-geocoder/1.0' } });
  if (!res.ok) throw new Error(`Photon ${res.status} for ${url}`);
  await sleep(1100); // be polite to the public instance
  return (await res.json()).features || [];
}

function distanceM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const coords = (f) => ({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });
const FOOD = new Set(['restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'food_court', 'biergarten', 'ice_cream']);

const places = JSON.parse(await readFile(FILE, 'utf8'));
for (const p of places) {
  if (p.lat && p.lng && !force) continue;
  const query = p.geocodeQuery || `${p.address}, ${p.postcode} Wien`;
  const addrHits = await photon({ q: query, limit: 5, lat: VIENNA.lat, lon: VIENNA.lon, lang: 'de' });
  const addr = addrHits.find((f) => f.properties.postcode === p.postcode) || addrHits[0];
  if (!addr) { console.warn(`✗ ${p.name}: address not found (${query})`); continue; }
  const a = coords(addr);

  const poiHits = await photon({ q: p.name.replace(/\s+\d{4}$/, ''), limit: 10, lat: a.lat, lon: a.lon, lang: 'de' });
  const poi = poiHits
    .filter((f) => f.properties.osm_key === 'amenity' && FOOD.has(f.properties.osm_value))
    .map((f) => ({ f, d: distanceM(a, coords(f)) }))
    .filter((x) => x.d < 150)
    .sort((x, y) => x.d - y.d)[0];

  const best = poi ? coords(poi.f) : a;
  p.lat = Number(best.lat.toFixed(6));
  p.lng = Number(best.lon.toFixed(6));
  p.osmId = poi ? `${poi.f.properties.osm_type}${poi.f.properties.osm_id}` : '';
  p.geocodedBy = poi ? 'osm-poi' : 'address';
  console.log(`${poi ? '✓ POI ' : '· addr'} ${p.name} → ${p.lat}, ${p.lng}${poi ? ` (${poi.f.properties.name}, ${Math.round(poi.d)} m)` : ''}`);
}
await writeFile(FILE, JSON.stringify(places, null, 2) + '\n');
