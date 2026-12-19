import { describe, expect, it } from 'vitest';
import { applySync, emptyReplica } from './data/replica';
import { emptyFilters, matchesFilters, matchesSearch, sortInfos } from './domain/filters';
import { districtOf } from './domain/labels';
import { buildPlaceInfos } from './domain/places';
import { dietInfo, menuDietStats, menuStars, summarizeRatings } from './domain/scores';
import type { Dish, Place, Rating } from './types';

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
