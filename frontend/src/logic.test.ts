import { describe, expect, it } from 'vitest';
import { applySync, applyWrite, emptyReplica, mergeRows, stripPending } from './data/replica';
import { cityKey, priceSymbol } from './domain/geo';
import { appendAnswer, dishPictures, parseMenuAnswer, parsePrice, placePictures, toServerDish } from './domain/menuImport';
import { applyFacts, bilingual, factChanges } from './domain/placeImport';
import { dishHits, dishKeys, dishPriceChange, dishRef, dishScores, formatPrice, menuPriceChanges, menuSections, recommended } from './domain/dishes';
import { applyOsmTags, emptyDraft, findExisting, photonToDraft, type PhotonFeature } from './domain/osm';
import { coverPhoto, initials, photoUrl } from './domain/photos';
import { parseHash } from './ui/routes';
import { emptyFilters, matchesFilters, matchesSearch, sortInfos } from './domain/filters';
import { districtOf } from './domain/labels';
import { buildPlaceInfos } from './domain/places';
import { dietInfo, menuDietStats, menuStars, summarizeRatings } from './domain/scores';
import type { Dish, Photo, Place, Rating } from './types';

const place = (over: Partial<Place> = {}): Place => ({
  id: 'p1',
  name: 'Tofu und Chili',
  cuisines: ['chinese'],
  postcode: '1060',
  priceLevel: 2,
  tags: ['cash_only'],
  dietEstimate: { vegan: 4 },
  ...over,
});
const dish = (course: Dish['course'], vegan: 'yes' | 'no' | 'on_request'): Dish => ({
  id: Math.random().toString(36).slice(2),
  placeId: 'p1',
  menuId: 'm1',
  course,
  diet: { vegan },
});

describe('applySync', () => {
  it('replaces everything on reset and drops tombstones', () => {
    const r = applySync(emptyReplica(), { rev: 5, epoch: 'e1', reset: true, tables: { Places: [place(), { id: 'gone', deleted: true }] } });
    expect(r.rev).toBe(5);
    expect(r.tables.Places.map((p) => p.id)).toEqual(['p1']);
  });

  it('upserts and deletes on deltas, keeps untouched tables', () => {
    const base = applySync(emptyReplica(), {
      rev: 5,
      epoch: 'e1',
      reset: true,
      tables: { Places: [place(), place({ id: 'p2', name: 'B' })], Users: [{ id: 'u1' }] },
    });
    const next = applySync(base, {
      rev: 7,
      epoch: 'e1',
      tables: { Places: [place({ id: 'p1', name: 'Renamed' }), { id: 'p2', deleted: true }, place({ id: 'p3' })] },
    });
    expect(next.rev).toBe(7);
    expect((next.tables.Places as Place[]).map((p) => `${p.id}:${p.name}`)).toEqual(['p1:Renamed', 'p3:Tofu und Chili']);
    expect(next.tables.Users).toBe(base.tables.Users);
  });

  it('returns the same object when already up to date', () => {
    const base = { rev: 3, epoch: 'e', tables: {} };
    expect(applySync(base, { rev: 3, epoch: 'e', upToDate: true })).toBe(base);
  });
});

describe('scores', () => {
  it('averages ratings and per-diet ratings', () => {
    const rs: Rating[] = [
      { id: 'a', targetType: 'place', targetId: 'p1', userId: 'u1', overall: 4, diets: { vegan: 5 } },
      { id: 'b', targetType: 'place', targetId: 'p1', userId: 'u2', overall: 5, details: { food: 4 } },
      { id: 'c', targetType: 'place', targetId: 'p1', userId: 'u3', overall: 9 }, // invalid, ignored
    ];
    const s = summarizeRatings(rs);
    expect(s.count).toBe(2);
    expect(s.overall).toBe(4.5);
    expect(s.diets.vegan).toEqual({ avg: 5, count: 1 });
    expect(s.details.food).toEqual({ avg: 4, count: 1 });
  });

  it('counts menu dishes per course and ignores drinks', () => {
    const stats = menuDietStats([dish('main', 'yes'), dish('main', 'no'), dish('side', 'on_request'), dish('dessert', 'no'), dish('drink', 'yes')], 'vegan')!;
    expect(stats.mains).toEqual({ yes: 1, onRequest: 0, total: 2 });
    expect(stats.startersSides).toEqual({ yes: 0, onRequest: 1, total: 1 });
    expect(stats.desserts).toEqual({ yes: 0, onRequest: 0, total: 1 });
    // weighted share = (2*1 + 0.5 + 0) / (2*2 + 1 + 1) = 2.5/6 ≈ 0.42 → 4 stars
    expect(menuStars(stats)).toBe(4);
  });

  it('maps shares to stars', () => {
    const s = (yes: number, total: number) => menuStars({ mains: { yes, onRequest: 0, total }, startersSides: { yes: 0, onRequest: 0, total: 0 }, desserts: { yes: 0, onRequest: 0, total: 0 } });
    expect(s(0, 10)).toBe(1);
    expect(s(1, 20)).toBe(2);
    expect(s(2, 10)).toBe(3);
    expect(s(4, 10)).toBe(4);
    expect(s(5, 10)).toBe(5);
  });

  it('combines menu and members, falls back to the estimate', () => {
    expect(dietInfo({ dishes: [], estimate: 4 }, 'vegan').combined).toBe(4);
    expect(dietInfo({ dishes: [], members: { avg: 3, count: 2 }, estimate: 4 }, 'vegan').combined).toBe(3);
    const both = dietInfo({ dishes: [dish('main', 'yes')], members: { avg: 3, count: 1 } }, 'vegan');
    expect(both.menu?.stars).toBe(5);
    expect(both.combined).toBe(4);
  });
});

describe('filters and search', () => {
  const infos = buildPlaceInfos({
    places: [place(), place({ id: 'p2', name: 'Gasthaus Lechner', cuisines: ['viennese'], postcode: '1090', tags: [], dietEstimate: { vegan: 1 } })],
    menus: [],
    dishes: [],
    ratings: [],
  });

  it('filters by diet minimum, cuisine, district and tags', () => {
    const f = emptyFilters();
    expect(infos.filter((i) => matchesFilters(i, { ...f, diets: ['vegan'], dietMin: 3 })).map((i) => i.place.id)).toEqual(['p1']);
    expect(infos.filter((i) => matchesFilters(i, { ...f, diets: ['vegetarian'] }))).toHaveLength(0);
    expect(infos.filter((i) => matchesFilters(i, { ...f, cuisines: ['viennese'] })).map((i) => i.place.id)).toEqual(['p2']);
    expect(infos.filter((i) => matchesFilters(i, { ...f, districts: [6] })).map((i) => i.place.id)).toEqual(['p1']);
    expect(infos.filter((i) => matchesFilters(i, { ...f, tags: ['cash_only'] })).map((i) => i.place.id)).toEqual(['p1']);
  });

  it('searches names, cuisines in both languages and districts, ignoring accents', () => {
    const ids = (q: string) => infos.filter((i) => matchesSearch(i, q)).map((i) => i.place.id);
    expect(ids('chinesisch')).toEqual(['p1']);
    expect(ids('alsergrund')).toEqual(['p2']);
    expect(ids('wienerisch lechner')).toEqual(['p2']);
    expect(ids('TOFU')).toEqual(['p1']);
  });

  it('sorts unrated places by name', () => {
    expect(sortInfos(infos, 'rating', null, 'en').map((i) => i.place.id)).toEqual(['p2', 'p1']);
  });
});

describe('districts', () => {
  it('maps Vienna postcodes', () => {
    expect(districtOf('1060')).toBe(6);
    expect(districtOf(1230)).toBe(23);
    expect(districtOf('1240')).toBeNull();
    expect(districtOf('4020')).toBeNull();
  });
});

describe('routes', () => {
  const tok = `s${'a'.repeat(15)}.${'0123456789abcdef'.repeat(4)}.${'Ab_-'.repeat(5)}xy`;
  it('parses pages and email links', () => {
    expect(parseHash('#/me')).toEqual({ name: 'me' });
    expect(parseHash('#/admin')).toEqual({ name: 'admin' });
    expect(parseHash(`#/signin/${tok}`)).toEqual({ name: 'signin', token: tok });
    expect(parseHash(`#/review/${tok}`)).toEqual({ name: 'review', token: tok });
  });
  it('never passes malformed tokens on', () => {
    expect(parseHash('#/signin/<script>')).toEqual({ name: 'signin', token: '' });
    expect(parseHash(`#/signin/${tok}x`)).toEqual({ name: 'signin', token: '' });
    expect(parseHash('#/signin')).toEqual({ name: 'signin', token: '' });
    expect(parseHash('#/place/..%2F')).toEqual({ name: 'map' });
  });
  it('parses the import pages', () => {
    expect(parseHash('#/place/tofu-und-chili/import')).toEqual({ name: 'import', id: 'tofu-und-chili' });
    expect(parseHash('#/place/tofu-und-chili/menu')).toEqual({ name: 'menu', id: 'tofu-und-chili' });
    expect(parseHash('#/place/tofu-und-chili/imports')).toEqual({ name: 'map' });
  });
});

describe('mergeRows', () => {
  it('upserts returned rows and removes tombstones without touching the revision', () => {
    const base = applySync(emptyReplica(), { rev: 3, epoch: 'e', reset: true, tables: { Photos: [{ id: 'a' }, { id: 'b' }] } });
    const next = mergeRows(base, 'Photos', [{ id: 'a', deleted: true }, { id: 'c', rev: 4 }]);
    expect(next.rev).toBe(3);
    expect(next.tables.Photos.map((r) => r.id).sort()).toEqual(['b', 'c']);
    expect(mergeRows(base, 'Photos', [])).toBe(base);
  });
});

describe('photos', () => {
  it('builds Drive image URLs only for plausible ids', () => {
    expect(photoUrl({ id: 'p', targetType: 'user', driveFileId: '1AbC_def-GHIjkl' }, 64)).toBe('https://lh3.googleusercontent.com/d/1AbC_def-GHIjkl=s64');
    expect(photoUrl({ id: 'p', targetType: 'user', driveFileId: 'x/../y?z' }, 64)).toBeNull();
    expect(photoUrl(undefined, 64)).toBeNull();
  });
  it('picks the cover: newest member photo, else the first web picture', () => {
    const ph = (id: string, createdAt: string, source?: string): Photo => ({ id, targetType: 'place', driveFileId: `f${id}xxxxxxxxxx`, createdAt, source });
    const web = [ph('w1', '2026-12-01T10:00:00Z', 'https://x.example/'), ph('w2', '2026-12-01T10:00:00Z', 'https://x.example/'), ph('w0', '2026-12-02T10:00:00Z', 'https://y.example/')];
    expect(coverPhoto(web)?.id).toBe('w1');
    expect(coverPhoto([...web, ph('m1', '2026-11-01T10:00:00Z'), ph('m2', '2026-11-05T10:00:00Z')])?.id).toBe('m2');
    expect(coverPhoto([])).toBeUndefined();
  });
  it('makes initials', () => {
    expect(initials('Ann Marie Berg')).toBe('AB');
    expect(initials('  zoë ')).toBe('Z');
    expect(initials('')).toBe('?');
  });
});

describe('more cities', () => {
  it('only has districts in Vienna', () => {
    expect(districtOf('1060', 'AT', 'Wien')).toBe(6);
    expect(districtOf('1060')).toBe(6); // starting list: no country, no city
    expect(districtOf('1060', 'DE', 'Berlin')).toBeNull();
    expect(districtOf('4020', 'AT', 'Linz')).toBeNull();
  });
  it('shows prices in the local currency', () => {
    expect(priceSymbol(undefined)).toBe('€');
    expect(priceSymbol('it')).toBe('€');
    expect(priceSymbol('GB')).toBe('£');
    expect(priceSymbol('JP')).toBe('¥');
    expect(priceSymbol('ZZ')).toBe('€');
  });
  it('groups by city and filters by city and saved places', () => {
    expect(cityKey(undefined, 'Wien')).toBe('AT|Wien');
    expect(cityKey('pt', ' Lisboa ')).toBe('PT|Lisboa');
    const [vienna, lisbon] = buildPlaceInfos({
      places: [place({ city: 'Wien' }), place({ id: 'p2', name: 'Tasca', city: 'Lisboa', country: 'PT', postcode: '1100-001' })],
      menus: [],
      dishes: [],
      ratings: [],
    });
    expect(vienna.district).toBe(6);
    expect(lisbon.district).toBeNull();
    expect(lisbon.city).toBe('PT|Lisboa');
    const f = { ...emptyFilters(), cities: ['PT|Lisboa'] };
    expect(matchesFilters(vienna, f)).toBe(false);
    expect(matchesFilters(lisbon, f)).toBe(true);
    const saved = { ...emptyFilters(), savedOnly: true };
    expect(matchesFilters(lisbon, saved, new Set(['place:p2']))).toBe(true);
    expect(matchesFilters(vienna, saved, new Set(['place:p2']))).toBe(false);
    expect(matchesSearch(lisbon, 'portugal')).toBe(true);
  });
});

describe('OpenStreetMap', () => {
  const feature: PhotonFeature = {
    geometry: { coordinates: [-9.1393, 38.7223] },
    properties: {
      osm_type: 'N', osm_id: 123, osm_value: 'restaurant', name: 'Tasca do Chico', street: 'Rua do Diário de Notícias',
      housenumber: '39', postcode: '1200-141', city: 'Lisboa', countrycode: 'pt',
    },
  };
  it('turns a search result into a draft', () => {
    const d = photonToDraft(feature);
    expect(d).toMatchObject({ name: 'Tasca do Chico', address: 'Rua do Diário de Notícias 39', city: 'Lisboa', country: 'PT', osmId: 'N123' });
    expect(d.lat).toBeCloseTo(38.7223);
    expect(d.lng).toBeCloseTo(-9.1393);
  });
  it('maps OSM tags to cuisines, tags and contact data', () => {
    const d = applyOsmTags(emptyDraft(), {
      cuisine: 'pizza;portuguese;fado_house',
      'contact:phone': '+351 21 343 1040;+351 961 339 696',
      website: 'https://tascadochico.example',
      'payment:cash': 'yes',
      'payment:cards': 'no',
      reservation: 'no',
      takeaway: 'yes',
    });
    expect(d.cuisines).toEqual(['italian', 'portuguese']);
    expect(d.cuisineDetail).toBe('Fado house');
    expect(d.phone).toBe('+351 21 343 1040');
    expect(d.website).toBe('https://tascadochico.example');
    expect(d.tags).toEqual(['cash_only', 'takeaway', 'no_reservations']);
    expect(applyOsmTags(emptyDraft(), { website: 'javascript:alert(1)' }).website).toBe('');
  });
  it('finds a place that is already in MolEats', () => {
    const known = [place({ id: 'a', name: 'Tasca do Chico', lat: 38.7223, lng: -9.1393 }), place({ id: 'b', name: 'Other', osmId: 'N9' })];
    expect(findExisting(known, { name: 'tasca do chico', lat: 38.7228, lng: -9.1393 })?.id).toBe('a'); // ~55 m
    expect(findExisting(known, { name: 'Tasca do Chico', lat: 38.73, lng: -9.1393 })).toBeNull(); // ~860 m
    expect(findExisting(known, { name: 'Renamed', osmId: 'N9', lat: null, lng: null })?.id).toBe('b');
    expect(findExisting(known, { name: 'Tasca do Chico', lat: 38.7223, lng: -9.1393 }, 'a')).toBeNull();
  });
});

describe('writes', () => {
  const base = { rev: 5, epoch: 'e1', tables: { Comments: [{ id: 'c1', text: 'hi' } as never] } };
  it('moves to the new revision when the write was the only change', () => {
    const next = applyWrite(base, { rev: 6, epoch: 'e1', tables: { Comments: [{ id: 'c2', text: 'new' } as never] } });
    expect(next.rev).toBe(6);
    expect(next.tables.Comments.map((r) => r.id).sort()).toEqual(['c1', 'c2']);
  });
  it('only merges rows when others wrote in between', () => {
    const next = applyWrite(base, { rev: 8, epoch: 'e1', tables: { Comments: [{ id: 'c1', deleted: true }] } });
    expect(next.rev).toBe(5); // the next sync fetches revisions 6–7
    expect(next.tables.Comments).toEqual([]);
  });
  it('drops unconfirmed rows on startup', () => {
    const withPending = mergeRows(base, 'Comments', [{ id: 'c9', pending: true } as never]);
    expect(withPending.tables.Comments).toHaveLength(2);
    expect(stripPending(withPending).tables.Comments.map((r) => r.id)).toEqual(['c1']);
    expect(stripPending(base)).toBe(base);
  });
  it('parses the add and edit pages', () => {
    expect(parseHash('#/add')).toEqual({ name: 'add' });
    expect(parseHash('#/place/tasca-1a2b3c/edit')).toEqual({ name: 'edit', id: 'tasca-1a2b3c' });
    expect(parseHash('#/place/tasca-1a2b3c/delete')).toEqual({ name: 'map' });
  });
  it('parses the menu import and dish pages', () => {
    expect(parseHash('#/place/tasca-1a2b3c/menu')).toEqual({ name: 'menu', id: 'tasca-1a2b3c' });
    expect(parseHash('#/place/tasca-1a2b3c/dish/mapo-tofu-2')).toEqual({ name: 'dish', id: 'tasca-1a2b3c', key: 'mapo-tofu-2' });
    expect(parseHash('#/place/tasca-1a2b3c/dish/Mapo%20Tofu')).toEqual({ name: 'place', id: 'tasca-1a2b3c' });
    expect(parseHash('#/place/tasca-1a2b3c/dish/%E0%A4%A')).toEqual({ name: 'place', id: 'tasca-1a2b3c' });
    expect(parseHash('#/place/tasca-1a2b3c/dish/')).toEqual({ name: 'map' });
  });
});

describe('menu import', () => {
  const block = (dishes: object[], extra: object = {}) =>
    JSON.stringify({ format: 'moleats.menu.v1', status: 'ok', restaurant: { name: 'Tofu und Chili', currency: 'EUR', menuDate: '2026-11', priceLevel: 2 }, sources: [{ note: 'photos' }], dishes, ...extra }, null, 2);
  const d = (nameOrig: string, price: unknown, course = 'main', extra: object = {}) => ({ nameOrig, price, course, diet: { vegan: 'yes', vegetarian: 'yes' }, ...extra });

  it('finds the JSON inside chat text and code fences', () => {
    const r = parseMenuAnswer(`Sure! Here is the menu:\n\n\`\`\`json\n${block([d('Mapo Tofu', 13.9), d('Bier', 4.2, 'drink')])}\n\`\`\`\nLet me know {if} you need more.`, 'EUR');
    expect(r.problem).toBeUndefined();
    expect(r.dishes.map((x) => x.nameOrig)).toEqual(['Mapo Tofu', 'Bier']);
    expect(r.meta).toMatchObject({ currency: 'EUR', menuDate: '2026-11', priceLevel: 2, name: 'Tofu und Chili' });
    expect(r.dishes[0].diet).toMatchObject({ vegan: 'yes', gluten_free: 'unknown' });
    expect(r.incomplete).toBe(false);
  });
  it('explains what is wrong', () => {
    expect(parseMenuAnswer('I cannot help with that.', 'EUR').problem).toBe('no_data');
    expect(parseMenuAnswer('{"format":"moleats.recipe.v1","title":"x"}', 'EUR')).toMatchObject({ problem: 'wrong_type', otherType: 'recipe' });
    expect(parseMenuAnswer('{"format":"moleats.menu.v1","status":"cannot_browse","dishes":[]}', 'EUR').problem).toBe('cannot_browse');
    expect(parseMenuAnswer('{"format":"moleats.menu.v1","status":"menu_not_found","dishes":[]}', 'EUR').problem).toBe('menu_not_found');
    expect(parseMenuAnswer('{"format":"moleats.menu.v1","dishes":[{"price":3}]}', 'EUR').problem).toBe('no_dishes');
  });
  it('repairs slips and converts prices', () => {
    const text = '{"format":"moleats.menu.v1","restaurant":{"currency":"EUR"},"dishes":[{"nameOrig":"Wiener Schnitzel","price":"14,50 €","course":"Hauptspeise",},{"nameOrig":"Kaiserschmarrn","price":"9,-","course":"dessert"},]}';
    const r = parseMenuAnswer(text, 'EUR');
    expect(r.dishes.map((x) => [x.price, x.course])).toEqual([[14.5, 'main'], [9, 'dessert']]);
    expect(r.notices).toEqual(expect.arrayContaining([{ code: 'json_repaired' }, { code: 'prices_converted', n: 2 }]));
    expect([parsePrice('€ 9.90').value, parsePrice('1.200 ¥').value, parsePrice('1.234,50').value, parsePrice('ask').value]).toEqual([9.9, 1200, 1234.5, null]);
    expect(parsePrice('12–15 €')).toMatchObject({ value: 12, range: true });
  });
  it('keeps the complete dishes of a cut-off answer and joins the rest', () => {
    const full = block([d('A', 1), d('B', 2), d('C', 3)]);
    const cut = full.slice(0, full.indexOf('"C"') + 10);
    const first = parseMenuAnswer('Here you go: ' + cut, 'EUR');
    expect(first.problem).toBeUndefined();
    expect(first.incomplete).toBe(true);
    expect(first.dishes.map((x) => x.nameOrig)).toEqual(['A', 'B']);
    expect(first.notices[0]).toEqual({ code: 'truncated', n: 2, last: 'B' });
    expect(first.meta.currency).toBe('EUR');
    const rest = parseMenuAnswer(block([d('B', 2), d('C', 3), d('D', 4)]), 'EUR');
    const joined = appendAnswer(first, rest);
    expect(joined.dishes.map((x) => x.nameOrig)).toEqual(['A', 'B', 'C', 'D']);
    expect(joined.incomplete).toBe(false);
    expect(joined.notices.some((n) => n.code === 'truncated')).toBe(false);
  });
  it('flags gaps per dish and falls back sensibly', () => {
    const r = parseMenuAnswer(block([{ name: { en: 'Pad thai' }, price: null, course: 'chef special', diet: { glutenFree: true, 'dairy-free': 'on request' } }]), 'THB');
    const x = r.dishes[0];
    expect(x.nameOrig).toBe('Pad thai');
    expect(x.issues).toEqual(['name_from_translation', 'price_missing', 'course_unknown']);
    expect(x.course).toBe('main');
    expect(x.diet).toMatchObject({ gluten_free: 'yes', lactose_free: 'on_request', vegan: 'unknown' });
    const missing = parseMenuAnswer('{"format":"moleats.menu.v1","dishes":[{"nameOrig":"X","price":5}]}', 'GBP');
    expect(missing.meta.currency).toBe('GBP');
    expect(missing.notices).toContainEqual({ code: 'currency_missing', currency: 'GBP' });
  });
  it('normalises Wikipedia titles and builds the server payload', () => {
    const r = parseMenuAnswer(block([d('Mapo Tofu', 13.9, 'main', { conceptKey: 'https://en.wikipedia.org/wiki/Mapo_tofu', ingredients: [{ de: 'Tofu', en: 'Tofu', wiki: 'tofu' }, 'Chili'] })]), 'EUR');
    expect(r.dishes[0].conceptKey).toBe('Mapo tofu');
    expect(r.dishes[0].ingredients).toEqual([{ de: 'Tofu', en: 'Tofu', wiki: 'Tofu' }, { en: 'Chili' }]);
    expect(toServerDish(r.dishes[0]).diet).toEqual({ vegan: 'yes', vegetarian: 'yes' });
  });
});

describe('restaurant import', () => {
  const answer = (over: object = {}) =>
    'Here is what I found:\n```json\n' +
    JSON.stringify({
      format: 'moleats.restaurant.v1',
      status: 'ok',
      restaurant: {
        name: 'Tofu und Chili', address: 'Burggasse 76', postcode: '1070', city: 'Wien', country: 'at', website: 'https://tofu.example/',
        phone: '+43 1 234567', cuisines: ['Chinese', 'Sichuan', 'noodle'], tags: ['takeaway', 'free_wifi'], priceLevel: 2, currency: 'EUR',
        description: { de: 'Sichuanküche.', en: 'Sichuan food.' }, openingHours: 'Di-So 11-22; Mo off', hours: { de: 'Küche bis 21:30', en: 'Kitchen until 21:30' }, wikipedia: null,
        dietEstimate: { vegan: 4, glutenFree: 2, keto: 5, halal: 9 },
      },
      pictures: [{ url: 'https://tofu.example/img/room.jpg' }, { url: 'https://tofu.example/img/mapo.jpg', dish: 'Mapo Tofu' }, { url: 'https://tofu.example/logo.svg' }, { url: 'javascript:alert(1)' }, 'https://tofu.example/img/x.webp', { url: 'https://tofu.example/img/old.jpg', dish: 'Not on the menu' }],
      sources: [{ url: 'https://tofu.example/menu', date: '2026-11' }],
      dishes: [{ nameOrig: 'Mapo Tofu', price: 13.9, course: 'main', picture: 'https://tofu.example/img/mapo.jpg' }, { nameOrig: 'Dan Dan Mian', price: 12.5, course: 'main', picture: 'https://tofu.example/img/dandan.jpg' }],
      ...over,
    }) +
    '\n```';

  it('reads the facts, the pictures and the menu', () => {
    const r = parseMenuAnswer(answer(), 'EUR');
    expect(r.problem).toBeUndefined();
    expect(r.kind).toBe('restaurant');
    expect(r.place).toMatchObject({ name: 'Tofu und Chili', country: 'AT', cuisines: ['chinese', 'asian'], cuisineDetail: 'Sichuan', tags: ['takeaway'], priceLevel: 2, dietEstimate: { vegan: 4, gluten_free: 2 } });
    expect(r.place!.wiki).toBeUndefined();
    expect(r.place).toMatchObject({ openingHours: 'Tu-Su 11:00-22:00; Mo off', hours: { en: 'Kitchen until 21:30' } });
    // older answers: the hours as text only
    const old = parseMenuAnswer(answer().replace('"openingHours":"Di-So 11-22; Mo off","hours":{"de":"Küche bis 21:30","en":"Kitchen until 21:30"}', '"hours":{"de":"Di–So 11–22, Mo Ruhetag","en":"Tue–Sun 11–22"}'), 'EUR');
    expect(old.place!.openingHours).toBe('Tu-Su 11:00-22:00; Mo off');
    expect(old.place!.hours).toBeUndefined(); // only repeated the hours
    const odd = parseMenuAnswer(answer().replace('"openingHours":"Di-So 11-22; Mo off"', '"openingHours":"Mo-Fr 11:00+"'), 'EUR');
    expect(odd.place!.openingHours).toBeUndefined();
    expect(r.dishes.map((d) => [d.nameOrig, d.picture])).toEqual([['Mapo Tofu', 'https://tofu.example/img/mapo.jpg'], ['Dan Dan Mian', 'https://tofu.example/img/dandan.jpg']]);
    expect(r.pictures.map((p) => p.url)).toEqual(['https://tofu.example/img/room.jpg', 'https://tofu.example/img/mapo.jpg', 'https://tofu.example/img/x.webp', 'https://tofu.example/img/old.jpg', 'https://tofu.example/img/dandan.jpg']);
    expect(placePictures(r).map((p) => p.url)).toEqual(['https://tofu.example/img/room.jpg', 'https://tofu.example/img/x.webp', 'https://tofu.example/img/old.jpg']);
    expect(dishPictures(r)).toEqual([{ url: 'https://tofu.example/img/mapo.jpg', dish: 'Mapo Tofu' }, { url: 'https://tofu.example/img/dandan.jpg', dish: 'Dan Dan Mian' }]);
  });
  it('works without a menu, and says when the restaurant was not found', () => {
    const r = parseMenuAnswer(answer({ dishes: [] }), 'EUR');
    expect(r.problem).toBeUndefined();
    expect(r.notices).toContainEqual({ code: 'no_menu' });
    expect(r.notices.some((n) => n.code === 'currency_missing')).toBe(false);
    expect(parseMenuAnswer('{"format":"moleats.restaurant.v1","status":"restaurant_not_found","restaurant":{},"dishes":[]}', 'EUR').problem).toBe('restaurant_not_found');
    expect(parseMenuAnswer('{"format":"moleats.restaurant.v1","status":"cannot_browse","dishes":[]}', 'EUR').problem).toBe('cannot_browse');
    expect(parseMenuAnswer('{"format":"moleats.restaurant.v1","status":"ok","restaurant":{},"dishes":[]}', 'EUR').problem).toBe('restaurant_not_found');
  });
  it('fills only the empty fields of the add form', () => {
    const r = parseMenuAnswer(answer(), 'EUR');
    const start = { ...emptyDraft(), name: 'Tofu & Chili', city: 'Vienna', tags: ['cash_only'] };
    const words = { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], closed: 'closed', always: 'Open 24 hours' };
    const { draft, filled } = applyFacts(start, r.place!, 'en', words);
    expect(draft).toMatchObject({ name: 'Tofu & Chili', city: 'Vienna', address: 'Burggasse 76', country: 'AT', cuisines: ['chinese', 'asian'], tags: ['cash_only', 'takeaway'], note: 'Sichuan food.', hours: 'Kitchen until 21:30', openingHours: 'Tue–Sun 11:00–22:00; Mon closed', lat: null });
    expect(filled).toEqual(['address', 'postcode', 'country', 'website', 'phone', 'cuisineDetail', 'cuisines', 'tags', 'priceLevel', 'note', 'hours', 'openingHours']);
    expect(applyFacts({ ...start, openingHours: 'Mo-Fr 9-17' }, r.place!, 'en', words).draft.openingHours).toBe('Mo-Fr 9-17');
    expect(bilingual('Sichuan food.', r.place!.description, 'en')).toEqual({ de: 'Sichuanküche.', en: 'Sichuan food.' });
    expect(bilingual('My own words', r.place!.description, 'en')).toBe('My own words');
    expect(bilingual('', r.place!.description, 'en')).toBe('');
  });
  it('offers changes for an existing place, pre-checking only empty fields', () => {
    const r = parseMenuAnswer(answer(), 'EUR');
    const p = place({ address: 'Burggasse 76', website: 'https://tofu.example', priceSource: 'menu', note: { en: 'Old note' } });
    const changes = Object.fromEntries(factChanges(p, r.place!).map((c) => [c.field, c]));
    expect(Object.keys(changes).sort()).toEqual(['city', 'country', 'cuisineDetail', 'cuisines', 'dietEstimate', 'hours', 'note', 'openingHours', 'phone', 'postcode', 'tags'].sort());
    expect(changes.openingHours).toMatchObject({ from: '', to: 'Tu-Su 11:00-22:00; Mo off', on: true });
    expect(factChanges(place({ openingHours: 'Tu-Su 11:00-22:00; Mo off' }), r.place!).some((c) => c.field === 'openingHours')).toBe(false);
    expect(changes.postcode).toMatchObject({ from: '1060', to: '1070', on: false });
    expect(changes.city).toMatchObject({ to: 'Wien', on: true });
    expect(changes.tags).toMatchObject({ to: ['cash_only', 'takeaway'], on: true });
    expect(changes.note.on).toBe(false);
    expect(changes.hours.on).toBe(true);
    expect(changes.dietEstimate.to).toEqual({ vegan: 4, gluten_free: 2 });
    expect(factChanges(place({ name: 'TOFU und Chili!' }), { cuisines: [], tags: [], name: 'Tofu und Chili' })).toEqual([]);
    expect(factChanges(place({ name: 'Something else' }), { cuisines: [], tags: [], name: 'Tofu und Chili' })[0]).toMatchObject({ field: 'name', on: false });
  });
});

describe('dishes', () => {
  it('keys dishes like the server, so a dish keeps its key across menus', () => {
    // same cases as tests/backend/menu.mjs
    expect(dishKeys([{ nameOrig: 'Mapo Tofu' }, { nameOrig: 'Gong Bao' }, { nameOrig: 'Gong Bao' }, { nameOrig: 'ผัดไทย', name: { en: 'Pad thai' } }, { nameOrig: '麻婆' }, { nameOrig: 'Frühlingsrolle' }, { nameOrig: 'Käsespätzle mit Röstzwiebeln' }]))
      .toEqual(['mapo-tofu', 'gong-bao', 'gong-bao-2', 'pad-thai', 'dish', 'fruhlingsrolle', 'kasespatzle-mit-rostzwiebeln']);
  });
  it('finds price changes against earlier menus', () => {
    expect(dishPriceChange({ price: 15.9, prevPrice: 13.9 })).toBeCloseTo(0.1439, 3);
    expect(dishPriceChange({ price: 13.9, prevPrice: 13.9 })).toBeNull();
    expect(dishPriceChange({ price: 13.9 })).toBeNull();
    expect(dishPriceChange({ prevPrice: 13.9 })).toBeNull();
    const c = menuPriceChanges([{ price: 11, prevPrice: 10 }, { price: 12.1, prevPrice: 10 }, { price: 9, prevPrice: 10 }, { price: 5 }])!;
    expect([c.up, c.down]).toEqual([2, 1]);
    expect(c.upAvg).toBeCloseTo(0.1537, 3); // geometric mean of +10 % and +21 %
    expect(c.downAvg).toBeCloseTo(-0.1, 6);
    expect(menuPriceChanges([{ price: 5 }])).toBeNull();
  });

  const dish = (id: string, key: string, section: string): Dish => ({ id: `dabc-${id}`, placeId: 'p1', menuId: 'm1', key, section: { de: section, en: section } });
  it('groups by section in menu order and finds recommendations', () => {
    const list = [dish('2', 'b', 'Mains'), dish('a', 'c', 'Drinks'), dish('0', 'a', 'Starters'), dish('1', 'd', 'Mains')];
    expect(menuSections(list, 'en').map((s) => `${s.title}:${s.dishes.map((x) => x.key).join('')}`)).toEqual(['Starters:a', 'Mains:db', 'Drinks:c']);
    const scores = dishScores([
      { id: 'r1', targetType: 'dish', targetId: 'p1.b', userId: 'u1', overall: 5 },
      { id: 'r2', targetType: 'dish', targetId: 'p1.b', userId: 'u2', overall: 4 },
      { id: 'r3', targetType: 'dish', targetId: 'p1.c', userId: 'u1', overall: 3 },
      { id: 'r4', targetType: 'place', targetId: 'p1', userId: 'u1', overall: 5 },
    ]);
    expect(scores.get('p1.b')).toEqual({ avg: 4.5, count: 2 });
    expect(recommended(list, scores).map(dishRef)).toEqual(['p1.b']);
  });
  it('says which dishes a search found', () => {
    const list: Dish[] = [
      { id: 'd1-0', placeId: 'p1', menuId: 'm1', key: 'mapo-tofu', nameOrig: 'Mapo Tofu', name: { de: 'Mapo-Tofu', en: 'Mapo tofu' } },
      { id: 'd1-1', placeId: 'p1', menuId: 'm1', key: 'gong-bao', nameOrig: 'Gōng Bǎo Jī Dīng', conceptKey: 'Kung Pao chicken' },
    ];
    expect(dishHits('Tofu & Chili', list, 'mapo').map((d) => d.key)).toEqual(['mapo-tofu']);
    expect(dishHits('Tofu & Chili', list, 'gong bao').map((d) => d.key)).toEqual(['gong-bao']);
    expect(dishHits('Tofu & Chili', list, 'kung pao').map((d) => d.key)).toEqual(['gong-bao']);
    expect(dishHits('Tofu & Chili', list, 'tofu')).toEqual([]); // the name itself matches
    expect(dishHits('Tofu & Chili', list, '  ')).toEqual([]);
  });
  it('formats prices in the menu currency', () => {
    expect(formatPrice(14.5, 'EUR', 'de').replace(/\s/g, ' ')).toBe('€ 14,50');
    expect(formatPrice(980, 'JPY', 'en')).toBe('JP¥980');
    expect(formatPrice(undefined, 'EUR', 'en')).toBe('');
  });
});

describe('trusted types HTML check', async () => {
  const { checkHtml } = await import('./trustedTypes');
  it('lets Leaflet markup through', () => {
    for (const html of [
      '<svg/>',
      '<span aria-hidden="true">&#215;</span>',
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      '<a href="https://leafletjs.com" title="A JavaScript library for interactive maps"><svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="12" height="8" viewBox="0 0 12 8" class="leaflet-attribution-flag"><path fill="#4C7BE1" d="M0 0h12v4H0z"/></svg> Leaflet</a>',
      'plain text',
    ])
      expect(checkHtml(html)).toBe(html);
  });
  it('blocks anything that could run code', () => {
    for (const html of [
      '<img src=x onerror=alert(1)>',
      '<img src="https://x.example/a.png">',
      '<a href="javascript:alert(1)">x</a>',
      '<span onclick="alert(1)">x</span>',
      '<span style="background:url(x)">x</span>',
      '<script>alert(1)</script>',
      '<svg><script>alert(1)</script></svg>',
      '<a href=https://x.example>x</a>',
      'a < b <',
      '<iframe srcdoc="x"></iframe>',
    ])
      expect(() => checkHtml(html)).toThrow();
  });
});

describe('error reports', async () => {
  const { vi } = await import('vitest');
  vi.stubGlobal('location', new URL('https://ann.github.io/MolEats/#/prices/receipt'));
  const { codePlace, stackPlace } = await import('./data/errorReport');
  it('keeps only places in the app’s own code', () => {
    expect(codePlace('https://ann.github.io/MolEats/assets/index-Ab12.js', 1, 2345)).toBe('assets/index-Ab12.js:1:2345');
    expect(codePlace('chrome-extension://abc/content.js', 1, 2)).toBe('');
    expect(codePlace('https://other.example/x.js', 1, 2)).toBe('');
    expect(codePlace('', 1, 2)).toBe('');
  });
  it('finds the first app line of a stack', () => {
    const stack = 'TypeError: x is undefined\n    at f (chrome-extension://abc/c.js:1:1)\n    at g (https://ann.github.io/MolEats/assets/prices-Zz9.js:3:77)\n    at h (https://ann.github.io/MolEats/assets/index-Ab12.js:1:5)';
    expect(stackPlace(stack)).toBe('assets/prices-Zz9.js:3:77');
    expect(stackPlace('g@https://ann.github.io/MolEats/assets/index-Ab12.js:1:5')).toBe('assets/index-Ab12.js:1:5');
    expect(stackPlace(undefined)).toBe('');
  });
});
