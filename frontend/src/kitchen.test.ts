import { describe, expect, it } from 'vitest';
import {
  addDays,
  canonicalKitchen,
  cleanKitchen,
  closestOptions,
  cookOptions,
  emptyKitchen,
  hasItem,
  haveFrom,
  ideasPrompt,
  ingredientCandidates,
  isBasic,
  kitchenHash,
  matchItem,
  mergeKitchen,
  onList,
  parseShopLine,
  purgeTombstones,
  shoppingFromPlan,
  shoppingText,
  stem,
  weekDays,
  weekStart,
  type KitchenData,
  type PlanEntry,
} from './domain/kitchen';
import { buildRecipeInfos } from './domain/recipes';
import { fromB64u, guessDeviceName, openFrom, sealFor, toB64u, type Keys } from './data/sealing';
import type { Rating, Recipe, RecipeData, RecipeVersion } from './types';

const k = (d: Partial<KitchenData>): KitchenData => ({ ...emptyKitchen(), ...d });

describe('kitchen merge', () => {
  const a = k({
    pantry: { 'f:u1': { id: 'f:u1', at: 10, name: 'Tofu', food: 'u1' } },
    shop: { s1: { id: 's1', at: 5, name: 'Milk' }, s2: { id: 's2', at: 7, name: 'Bread', done: true } },
  });
  const b = k({
    pantry: { 'f:u1': { id: 'f:u1', at: 20, name: '', del: true }, 'n:rice': { id: 'n:rice', at: 3, name: 'Rice' } },
    shop: { s1: { id: 's1', at: 9, name: 'Oat milk' }, s2: { id: 's2', at: 6, name: 'Bread' } },
  });

  it('newest entry wins, deletions travel as tombstones', () => {
    const m = mergeKitchen(a, b);
    expect(m.pantry['f:u1'].del).toBe(true);
    expect(m.pantry['n:rice'].name).toBe('Rice');
    expect(m.shop.s1.name).toBe('Oat milk');
    expect(m.shop.s2.done).toBe(true); // a's change is newer
  });

  it('gives the same result in any order, and again when merged twice', () => {
    const ab = mergeKitchen(a, b);
    const ba = mergeKitchen(b, a);
    expect(canonicalKitchen(ab)).toBe(canonicalKitchen(ba));
    expect(kitchenHash(ab)).toBe(kitchenHash(ba));
    expect(mergeKitchen(ab, b)).toBe(ab); // nothing new → same object
    expect(mergeKitchen(ab, ba)).toBe(ab);
  });

  it('breaks ties the same way on both devices', () => {
    const x = k({ plan: { p1: { id: 'p1', at: 5, date: '2026-12-21', slot: 'lunch', title: 'Soup' } } });
    const y = k({ plan: { p1: { id: 'p1', at: 5, date: '2026-12-21', slot: 'dinner', title: 'Soup' } } });
    expect(canonicalKitchen(mergeKitchen(x, y))).toBe(canonicalKitchen(mergeKitchen(y, x)));
  });

  it('hash ignores key order', () => {
    const x = k({ shop: { s1: { id: 's1', at: 1, name: 'A' }, s2: { id: 's2', at: 2, name: 'B' } } });
    const y = k({ shop: { s2: { name: 'B', at: 2, id: 's2' }, s1: { id: 's1', name: 'A', at: 1 } } });
    expect(kitchenHash(x)).toBe(kitchenHash(y));
    expect(kitchenHash(x)).not.toBe(kitchenHash(emptyKitchen()));
  });

  it('forgets tombstones after 60 days', () => {
    const now = Date.UTC(2026, 11, 20);
    const d = k({ shop: { old: { id: 'old', at: now - 61 * 864e5, name: '', del: true }, recent: { id: 'recent', at: now - 864e5, name: '', del: true } } });
    const p = purgeTombstones(d, now);
    expect(Object.keys(p.shop)).toEqual(['recent']);
    expect(purgeTombstones(p, now)).toBe(p);
  });

  it('cleans data from storage or another device', () => {
    const c = cleanKitchen({
      pantry: { 'f:u1': { at: 1, name: ' Tofu ', food: 'u1' }, 'bad id!': { at: 1, name: 'x' }, noname: { at: 1 } },
      plan: {
        p1: { at: 2, date: '2026-12-21', slot: 'lunch', recipeId: 'soup-1', servings: 2.4 },
        p2: { at: 2, date: '21.12.2026', slot: 'lunch', title: 'x' },
        p3: { at: 2, date: '2026-12-21', slot: 'brunch', title: 'x' },
        p4: { at: 2, date: '2026-12-21', slot: 'dinner' },
      },
      shop: { s1: { at: 3, name: 'Milk', amount: 1, unit: 'l', done: true, recipes: ['a', 7, 'b c'] }, s2: { at: 'x', name: 'y' }, s3: { at: 4, name: 'Eggs', unit: 'dozen', amount: -1 } },
      extra: { evil: true },
    });
    expect(Object.keys(c.pantry)).toEqual(['f:u1']);
    expect(c.pantry['f:u1'].name).toBe('Tofu');
    expect(Object.keys(c.plan)).toEqual(['p1']);
    expect(c.plan.p1.servings).toBe(2);
    expect(c.shop.s1).toEqual({ id: 's1', at: 3, name: 'Milk', amount: 1, unit: 'l', done: true, recipes: ['a'] });
    expect(c.shop.s3).toEqual({ id: 's3', at: 4, name: 'Eggs' });
    expect(c.shop.s2).toBeUndefined();
    expect(cleanKitchen(null)).toEqual(emptyKitchen());
    expect(cleanKitchen('x')).toEqual(emptyKitchen());
  });
});

describe('weeks', () => {
  it('starts on Monday, also across years and daylight saving', () => {
    expect(weekStart('2026-12-20')).toBe('2026-12-14'); // Sunday
    expect(weekStart('2026-12-21')).toBe('2026-12-21'); // Monday
    expect(weekStart('2027-01-01')).toBe('2026-12-28');
    expect(weekDays('2027-03-22')[6]).toBe('2027-03-28');
    expect(addDays('2027-03-27', 1)).toBe('2027-03-28'); // clocks change in Europe
    expect(addDays('2027-10-31', -1)).toBe('2027-10-30');
    expect(weekDays('2026-12-28')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });
});

describe('basics and what I have', () => {
  it('knows salt, pepper, oil and water', () => {
    for (const n of ['Salt', 'Salz und Pfeffer', 'black pepper, freshly ground', 'Olivenöl', 'olive oil', 'warm water', 'neutrales Öl', { de: 'Wasser', en: 'Water' }]) {
      expect(isBasic(n), String(JSON.stringify(n))).toBe(true);
    }
    for (const n of ['Sesame oil', 'Sesamöl', 'Cayenne pepper', 'Vegetable stock', 'Gemüsebrühe', 'Coconut water', 'Pepperoni', 'and']) {
      expect(isBasic(n), n).toBe(false);
    }
  });

  it('matches by food, by name in either language, or as a basic', () => {
    const have = haveFrom(
      [
        { id: 'f:u1', at: 1, name: 'Tofu', food: 'u1' },
        { id: 'n:zwiebeln', at: 1, name: 'Zwiebeln' },
      ],
      true,
    );
    expect(hasItem({ name: 'Firm tofu', food: 'u1' }, have)).toBe(true);
    expect(hasItem({ name: { de: 'Zwiebeln', en: 'Onions' } }, have)).toBe(true);
    expect(hasItem({ name: 'Onions' }, have)).toBe(false);
    expect(hasItem({ name: 'Salz' }, have)).toBe(true);
    expect(hasItem({ name: 'Salz' }, { ...have, basics: false })).toBe(false);
  });
});

const version = (recipeId: string, data: RecipeData): RecipeVersion => ({ id: `v-${recipeId}`, recipeId, version: 1, data });
const recipe = (id: string, title: string): Recipe => ({ id, title: { en: title, de: title }, version: 1, createdAt: '2026-12-01T00:00:00Z' });
const item = (en: string, de: string, extra: Partial<RecipeData['groups'][0]['items'][0]> = {}) => ({ name: { en, de }, ...extra });
const infos = buildRecipeInfos({
  recipes: [recipe('tofu', 'Tofu bowl'), recipe('omelette', 'Omelette'), recipe('curry', 'Curry')],
  versions: [
    version('tofu', { servings: 2, groups: [{ items: [item('Tofu', 'Tofu', { food: 'u1', amount: 400, unit: 'g' }), item('Rice', 'Reis', { amount: 150, unit: 'g' }), item('Salt', 'Salz')] }], steps: [] }),
    version('omelette', { servings: 2, groups: [{ items: [item('Eggs', 'Eier', { food: 'u9', amount: 4 }), item('Spinach', 'Spinat', { amount: 100, unit: 'g' }), item('Olive oil', 'Olivenöl', { amount: 1, unit: 'tbsp' })] }], steps: [] }),
    version('curry', {
      servings: 4,
      groups: [{ items: [item('Tofu', 'Tofu', { food: 'u1', amount: 0.6, unit: 'kg' }), item('Coconut milk', 'Kokosmilch', { amount: 400, unit: 'ml' }), item('Rice', 'Reis', { amount: 300, unit: 'g' }), item('Curry paste', 'Currypaste', { amount: 2, unit: 'tbsp' }), item('Lime', 'Limette', { amount: 1 })] }],
      steps: [],
    }),
  ],
  ratings: [{ id: 'r1', targetType: 'recipe', targetId: 'curry', userId: 'u', overall: 5 } as Rating],
});

describe('what can I cook', () => {
  const have = haveFrom(
    [
      { id: 'f:u1', at: 1, name: 'Tofu', food: 'u1' },
      { id: 'n:rice', at: 1, name: 'Reis' },
      { id: 'n:spinach', at: 1, name: 'Spinach' },
    ],
    true,
  );

  it('lists recipes by missing ingredients, best rated first', () => {
    const o = cookOptions(infos, have, 3);
    expect(o.map((x) => [x.info.recipe.id, x.missing.length])).toEqual([
      ['tofu', 0],
      ['omelette', 1],
      ['curry', 3],
    ]);
    expect(o[1].missing.map((i) => (i.name as { en: string }).en)).toEqual(['Eggs']);
    expect(cookOptions(infos, have, 2).map((x) => x.info.recipe.id)).toEqual(['tofu', 'omelette']);
    expect(cookOptions(infos, { ...have, basics: false }, 0).map((x) => x.info.recipe.id)).toEqual([]);
  });

  it('offers the ingredients of all recipes, most used first, one per food', () => {
    const c = ingredientCandidates(infos, 'de');
    expect(c[0]).toEqual({ key: 'n:rice', name: 'Reis', uses: 2 }); // ties: by name
    expect(c[1]).toEqual({ key: 'f:u1', name: 'Tofu', food: 'u1', uses: 2 });
    expect(c[2].uses).toBe(1);
    expect(c.find((x) => x.key === 'n:coconut milk')?.name).toBe('Kokosmilch');
    expect(new Set(c.map((x) => x.key)).size).toBe(c.length);
  });
});

describe('similar ingredients', () => {
  const groups: Record<string, number> = { uOn: 11, uBp: 11, uSoba: 20, uWok: 20, uPep: 2 };
  const names: Record<string, string[]> = { uOn: ['Onion', 'Zwiebel'], uSoba: ['Soba noodles', 'Soba-Nudeln'], uBp: ['Bell pepper', 'Paprika'] };
  const have = haveFrom(
    [
      { id: 'f:uOn', at: 1, name: 'Zwiebeln', food: 'uOn' },
      { id: 'f:uSoba', at: 1, name: 'Soba-Nudeln', food: 'uSoba' },
      { id: 'f:uBp', at: 1, name: 'Paprika', food: 'uBp' },
      { id: 'n:erbsen', at: 1, name: 'Erbsen' },
    ],
    false,
    (f) => groups[f],
    (f) => names[f] ?? [],
  );

  it('takes a singular and its plural to the same stem', () => {
    for (const [a, b] of [['onions', 'onion'], ['lemons', 'lemon'], ['zwiebeln', 'zwiebel'], ['karotten', 'karotte'], ['noodles', 'noodle'], ['tomatoes', 'tomato'], ['berries', 'berry'], ['linsen', 'linse'], ['chickens', 'chicken'], ['beans', 'bean'], ['erbsen', 'erbse']]) {
      expect(stem(a), a).toBe(stem(b));
    }
    expect(stem('tofu')).toBe('tofu');
    expect(stem('erbsen')).toBe('erbs'); // long enough for compounds (Tiefkühlerbsen)
  });

  it('the same thing in another form or language is a match', () => {
    expect(matchItem({ name: { en: 'Onions', de: 'Zwiebel' } }, have)).toEqual({ kind: 'have' });
    expect(matchItem({ name: 'onion' }, have)).toEqual({ kind: 'have' });
  });

  it('a more specific thing or another variety stands in', () => {
    expect(matchItem({ name: 'Red onion' }, have)).toEqual({ kind: 'swap', using: 'Zwiebeln' });
    expect(matchItem({ name: { en: 'Frozen peas', de: 'Tiefkühlerbsen' } }, have)).toEqual({ kind: 'swap', using: 'Erbsen' });
    expect(matchItem({ name: 'Wok noodles', food: 'uWok' }, have)).toEqual({ kind: 'swap', using: 'Soba-Nudeln' });
  });

  it('never across aisles, and products only exactly', () => {
    expect(matchItem({ name: 'Black pepper', food: 'uPep' }, have)).toBeNull();
    expect(matchItem({ name: 'Onion powder' }, have)).toBeNull();
    expect(matchItem({ name: { en: 'Pasta seasoning mix', de: 'Würzmischung für Nudeln' } }, have)).toBeNull();
  });

  it('optional ingredients are not missing, and the closest recipes come when none fits', () => {
    const wok = buildRecipeInfos({
      recipes: [recipe('wok', 'Wok')],
      versions: [
        version('wok', {
          servings: 2,
          groups: [
            {
              items: [
                item('Wok noodles', 'Wok-Nudeln', { food: 'uWok' }),
                item('Onions', 'Zwiebeln'),
                item('Seasoning mix', 'Würzmischung'),
                item('Peas', 'Erbsen', { note: { en: 'optional', de: 'optional' } }),
                item('Bean sprouts', 'Sojasprossen'),
                item('Tofu', 'Tofu'),
              ],
            },
          ],
          steps: [],
        }),
      ],
      ratings: [],
    });
    const o = cookOptions(wok, have, 3)[0];
    expect(o.missing.map((i) => (i.name as { en: string }).en)).toEqual(['Seasoning mix', 'Bean sprouts', 'Tofu']);
    expect(o.swaps.map((s) => s.using)).toEqual(['Soba-Nudeln']);
    expect(o.matched).toBe(3); // noodles (swap), onions, peas
    expect(cookOptions(wok, have, 2)).toEqual([]);
    expect(closestOptions(wok, have).map((x) => x.info.recipe.id)).toEqual(['wok']);
  });
});

describe('shopping list from the plan', () => {
  const plan = (recipeId: string, servings?: number): PlanEntry => ({ id: recipeId + servings, at: 1, date: '2026-12-21', slot: 'dinner', recipeId, servings });
  const data = (id: string) => infos.find((i) => i.recipe.id === id)?.data ?? null;
  const have = haveFrom([{ id: 'n:rice', at: 1, name: 'Rice' }], true);

  it('scales to the planned servings and adds up per food and unit', () => {
    const d = shoppingFromPlan([plan('tofu', 4), plan('curry', 4), plan('gone', 2)], data, have, 'en');
    const tofu = d.find((x) => x.name === 'Tofu')!;
    expect(tofu.amount).toBeCloseTo(1.4); // 800 g + 600 g
    expect(tofu.unit).toBe('kg');
    expect(tofu.recipes).toEqual(['tofu', 'curry']);
    const rice = d.find((x) => x.name === 'Rice')!;
    expect(rice).toMatchObject({ amount: 600, unit: 'g', have: true });
    expect(d.find((x) => x.name === 'Salt')).toMatchObject({ have: true });
    expect(d.find((x) => x.name === 'Lime')).toMatchObject({ amount: 1, have: false });
    expect(d.filter((x) => x.have).map((x) => x.name)).toEqual(['Rice', 'Salt']); // what you have comes last
    expect(d[0].have).toBe(false);
  });

  it('uses the recipe servings when none were planned, and the UI language', () => {
    const d = shoppingFromPlan([plan('omelette')], data, have, 'de');
    expect(d.map((x) => x.name).sort()).toEqual(['Eier', 'Olivenöl', 'Spinat']);
    expect(d.find((x) => x.name === 'Eier')?.amount).toBe(4);
  });

  it('knows what is already on the list', () => {
    const shop = [{ id: 's', at: 1, name: 'Eggs', food: 'u9' }, { id: 't', at: 1, name: 'milk', done: true }];
    expect(onList(shop, { name: 'Eier', food: 'u9' })).toBe(true);
    expect(onList(shop, { name: 'Milk' })).toBe(false); // already bought
    expect(onList(shop, { name: 'EGGS' })).toBe(true);
  });

  it('parses typed items and writes the list as text', () => {
    expect(parseShopLine('2 kg Kartoffeln')).toEqual({ name: 'Kartoffeln', amount: 2, unit: 'kg' });
    expect(parseShopLine('1,5 l Milch')).toEqual({ name: 'Milch', amount: 1.5, unit: 'l' });
    expect(parseShopLine('3 Zwiebeln')).toEqual({ name: 'Zwiebeln', amount: 3 });
    expect(parseShopLine('  Brot ')).toEqual({ name: 'Brot' });
    expect(parseShopLine('7up')).toEqual({ name: '7up' });
    expect(shoppingText([{ name: 'Milk', amount: '1 l' }, { name: 'Bread', done: true }])).toBe('☐ 1 l Milk\n☑ Bread');
  });
});

describe('recipe ideas prompt', () => {
  it('lists the ingredients and wishes in the UI language', () => {
    const en = ideasPrompt(['tofu', 'rice'], true, { servings: 2, minutes: 30, diets: ['vegan'], strict: false, count: 3 }, 'en');
    expect(en).toContain('I have these ingredients at home: tofu, rice.');
    expect(en).toContain('salt, pepper, oil and water');
    expect(en).toContain('Suggest 3 recipes');
    expect(en).toContain('for 2 servings, ready in at most 30 minutes, vegan');
    expect(en).toContain('(to buy)');
    expect(en).toContain('Answer in English.');
    const de = ideasPrompt(['Tofu'], false, { servings: 1, minutes: 0, diets: ['gluten_free', 'vegetarian'], strict: true, count: 5 }, 'de');
    expect(de).toContain('für 1 Portion, vegetarisch, glutenfrei');
    expect(de).toContain('Verwende nur diese Zutaten');
    expect(de).not.toContain('Salz');
    expect(de).toContain('Antworte auf Deutsch.');
  });
});

describe('device sync encryption', () => {
  async function device(): Promise<Keys> {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])) as CryptoKeyPair;
    return { priv: pair.privateKey, pub: toB64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))) };
  }
  const data = k({ shop: { s1: { id: 's1', at: 1, name: 'Hafermilch – 1 l', amount: 1, unit: 'l' } }, pantry: { 'f:u1': { id: 'f:u1', at: 2, name: 'Tofu', food: 'u1' } } });

  it('only the addressed device can open a message, and only in that direction', async () => {
    const [a, b, c] = await Promise.all([device(), device(), device()]);
    expect(a.pub).toMatch(/^[A-Za-z0-9_-]{87}$/);
    const msg = await sealFor(data, a, 'sa', 'sb', b.pub);
    expect(msg).toMatch(/^1\.[zn]\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(msg).not.toContain('Hafermilch');
    expect(await openFrom(msg, b, 'sa', 'sb', a.pub)).toEqual(data);
    await expect(openFrom(msg, c, 'sa', 'sc', a.pub)).rejects.toThrow(); // another device
    await expect(openFrom(msg, a, 'sb', 'sa', b.pub)).rejects.toThrow(); // replayed back to the sender
    const tampered = msg.slice(0, -2) + (msg.endsWith('A') ? 'B' : 'A') + msg.slice(-1);
    await expect(openFrom(tampered, b, 'sa', 'sb', a.pub)).rejects.toThrow();
    const again = await sealFor(data, a, 'sa', 'sb', b.pub);
    expect(again).not.toBe(msg); // fresh IV each time
  });

  it('base64url round trip and device names', () => {
    const bytes = new Uint8Array(70000).map((_, i) => (i * 7) % 256);
    expect(fromB64u(toB64u(bytes))).toEqual(bytes);
    expect(guessDeviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1', false)).toBe('Safari · iPhone');
    expect(guessDeviceName('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', false)).toBe('Firefox · Linux');
    expect(guessDeviceName('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36', true)).toBe('App · Android');
    expect(guessDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0', false)).toBe('Edge · Windows');
  });
});
