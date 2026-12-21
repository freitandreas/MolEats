import { describe, expect, it } from 'vitest';
import { bestFood, foodFromCustom, foodsFromCatalog, gramsOf, percentOfIntake, recipeNutrition, roundNutrient, searchFoods, type CatalogFile, type Food } from './domain/nutrition';
import { diffRecipes } from './domain/recipeDiff';
import { recipePrompt } from './ui/contrib/recipePrompt';
import { amountInput, draftFromImport, draftFromRecipe, draftToPayload, emptyRecipeDraft } from './domain/recipeDraft';
import { parseAmount, parseRecipeAnswer, parseUnit } from './domain/recipeImport';
import { buildRecipeInfos, dietFromFoods, emptyRecipeFilters, formatAmount, matchesRecipeFilters, recipeMatches, scaled, sortRecipes } from './domain/recipes';
import type { Rating, Recipe, RecipeData, RecipeVersion } from './types';

const catalog: CatalogFile = {
  version: 1,
  source: 'test',
  keys: ['kcal', 'protein', 'fat', 'carbs', 'b12', 'iron', 'salt'],
  foods: [
    { id: 'u1', en: 'Tofu, firm', de: 'Tofu, fest', d: 'VEGLH', n: [144, 17, 9, 3, 0, 2.7, 0.03], u: { slice: 80 } },
    { id: 'u2', en: 'Onion', de: 'Zwiebel', syn: ['onions', 'Zwiebeln'], d: 'VEGLH', n: [40, 1.1, 0.1, 9.3, 0, 0.2, 0.01], u: { piece: 110, cup: 160 } },
    { id: 'u3', en: 'Soy sauce', de: 'Sojasauce', d: 'VELH', n: [53, 8, 0.6, 4.9, 0, 1.5, 14.3], u: { tbsp: 16 }, gml: 1.08 },
    { id: 'u4', en: 'Beef, ground', de: 'Rinderfaschiertes', syn: ['Hackfleisch'], d: 'GLh', n: [254, 17, 20, 0, 2.1, 1.9, 0.17] },
    { id: 'u5', en: 'Milk, whole', de: 'Vollmilch', d: 'EGH', n: [61, 3.2, 3.3, 4.8, 0.45, 0, 0.1], gml: 1.03 },
    { id: 'u6', en: 'Garlic', de: 'Knoblauch', d: 'VEGLH', n: [149, 6.4, 0.5, 33, null, 1.7, 0.04], u: { clove: 3 } },
    { id: 'u7', en: 'Onion powder', de: 'Zwiebelpulver', d: 'VEGLH', n: [341, 10, 1, 79, 0, 3.9, 0.1] },
  ],
};
const foods = foodsFromCatalog(catalog);
const byId = new Map<string, Food>(foods.map((f) => [f.id, f]));

const data = (extra: Partial<RecipeData> = {}): RecipeData => ({
  servings: 2,
  prepMin: 10,
  cookMin: 20,
  groups: [
    { items: [{ name: { de: 'Tofu', en: 'Tofu' }, amount: 400, unit: 'g', food: 'u1' }, { name: { de: 'Zwiebel', en: 'Onion' }, amount: 1, food: 'u2' }] },
    { title: { en: 'Sauce' }, items: [{ name: { en: 'Soy sauce' }, amount: 2, unit: 'tbsp', food: 'u3' }, { name: { en: 'Salt' } }] },
  ],
  steps: [{ en: 'Dice the tofu.' }, { en: 'Fry the onion.' }, { en: 'Add everything.' }],
  ...extra,
});

describe('recipe infos', () => {
  const recipes: Recipe[] = [
    { id: 'mapo', title: { de: 'Mapo Tofu', en: 'Mapo tofu' }, version: 2, cuisines: ['chinese'], course: 'main', diet: { vegan: 'yes' }, createdAt: '2026-01-01' },
    { id: 'spicy', title: { en: 'Spicy mapo' }, version: 1, parentId: 'mapo', parentVersion: 1, createdAt: '2026-02-01' },
    { id: 'gone', title: { en: 'Gone' }, version: 1, deleted: true },
  ];
  const versions: RecipeVersion[] = [
    { id: 'v1', recipeId: 'mapo', version: 1, data: data({ servings: 2 }) },
    { id: 'v2', recipeId: 'mapo', version: 2, data: data({ servings: 4, prepMin: 15 }) },
    { id: 'v3', recipeId: 'spicy', version: 1, data: data() },
  ];
  const ratings: Rating[] = [
    { id: 'r1', targetType: 'recipe', targetId: 'mapo', userId: 'a', overall: 5 },
    { id: 'r2', targetType: 'recipe', targetId: 'mapo', userId: 'b', overall: 3 },
    { id: 'r3', targetType: 'place', targetId: 'mapo', userId: 'b', overall: 1 },
  ];
  const infos = buildRecipeInfos({ recipes, versions, ratings });
  const mapo = infos.find((i) => i.recipe.id === 'mapo')!;

  it('uses the current version and leaves out deleted recipes', () => {
    expect(infos.map((i) => i.recipe.id)).toEqual(['mapo', 'spicy']);
    expect(mapo.data?.servings).toBe(4);
    expect(mapo.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(mapo.minutes).toBe(35);
  });
  it('counts recipe ratings only and lists variations', () => {
    expect(mapo.rating.overall).toBe(4);
    expect(mapo.rating.count).toBe(2);
    expect(mapo.variations.map((r) => r.id)).toEqual(['spicy']);
  });
  it('searches titles in both languages and ingredients', () => {
    expect(recipeMatches(mapo, 'mapo')).toBe(true);
    expect(recipeMatches(mapo, 'zwiebel')).toBe(true);
    expect(recipeMatches(mapo, 'chinese tofu')).toBe(true);
    expect(recipeMatches(mapo, 'pasta')).toBe(false);
  });
  it('filters by diet, course, time and saved', () => {
    const f = emptyRecipeFilters();
    expect(matchesRecipeFilters(mapo, { ...f, diets: ['vegan'] })).toBe(true);
    expect(matchesRecipeFilters(mapo, { ...f, diets: ['halal'] })).toBe(false);
    expect(matchesRecipeFilters(mapo, { ...f, course: 'dessert' })).toBe(false);
    expect(matchesRecipeFilters(mapo, { ...f, quick: true })).toBe(false);
    expect(matchesRecipeFilters(mapo, { ...f, saved: true }, new Set(['recipe:mapo']))).toBe(true);
    expect(sortRecipes(infos)[0].recipe.id).toBe('mapo');
  });
});

describe('amounts', () => {
  it('scales and formats kitchen amounts', () => {
    expect(scaled(400, 2, 4)).toBe(800);
    expect(scaled(undefined, 2, 4)).toBeUndefined();
    expect(formatAmount(1.5, 'tbsp', 'en')).toBe('1½');
    expect(formatAmount(0.25, 'tsp', 'en')).toBe('¼');
    expect(formatAmount(2 / 3, 'cup', 'en')).toBe('⅔');
    expect(formatAmount(3, 'clove', 'en')).toBe('3');
    expect(formatAmount(266.67, 'g', 'en')).toBe('265');
    expect(formatAmount(12.4, 'g', 'en')).toBe('12');
    expect(formatAmount(1.25, 'kg', 'de')).toBe('1,25');
  });
  it('parses amounts and units from an answer', () => {
    expect(parseAmount('1 1/2')).toBe(1.5);
    expect(parseAmount('1½')).toBe(1.5);
    expect(parseAmount('0,5')).toBe(0.5);
    expect(parseAmount('2-3')).toBe(2.5);
    expect(parseAmount('to taste')).toBeNull();
    expect(parseAmount(0)).toBeNull();
    expect(parseUnit('EL')).toEqual({ unit: 'tbsp', factor: 1 });
    expect(parseUnit('Zehen')).toEqual({ unit: 'clove', factor: 1 });
    expect(parseUnit('dl')).toEqual({ unit: 'ml', factor: 100 });
    expect(parseUnit('')).toEqual({ unit: undefined, factor: 1 });
    expect(parseUnit('bucket')).toBeNull();
  });
});

describe('diet flags from foods', () => {
  const dietOf = (id: string) => byId.get(id)?.diet;
  it('is "yes" only when every ingredient fits', () => {
    const items = data().groups[0].items;
    expect(dietFromFoods(items, dietOf)).toEqual({ vegan: 'yes', vegetarian: 'yes', gluten_free: 'yes', lactose_free: 'yes', halal: 'yes' });
  });
  it('says "no" for one unfit food, "unknown" for unmatched ones, "on_request" for halal meat', () => {
    const flags = dietFromFoods([{ name: 'Beef', food: 'u4' }, { name: 'Milk', food: 'u5' }, { name: 'Salt' }], dietOf);
    expect(flags.vegan).toBe('no');
    expect(flags.gluten_free).toBe('unknown');
    expect(flags.lactose_free).toBe('no');
    const meat = dietFromFoods([{ name: 'Beef', food: 'u4' }], dietOf);
    expect(meat.halal).toBe('on_request');
    expect(dietFromFoods([{ name: 'Soy sauce', food: 'u3' }], dietOf).gluten_free).toBe('no');
  });
});

describe('nutrition', () => {
  it('turns amounts into grams', () => {
    expect(gramsOf({ name: 'x', amount: 0.4, unit: 'kg' }, byId.get('u1'))).toBe(400);
    expect(gramsOf({ name: 'x', amount: 2 }, byId.get('u2'))).toBe(220);
    expect(gramsOf({ name: 'x', amount: 2, unit: 'tbsp' }, byId.get('u3'))).toBe(32);
    expect(gramsOf({ name: 'x', amount: 250, unit: 'ml' }, byId.get('u5'))).toBeCloseTo(257.5);
    expect(gramsOf({ name: 'x', amount: 3, unit: 'clove' }, byId.get('u6'))).toBe(9);
    expect(gramsOf({ name: 'x', amount: 1, unit: 'handful', grams: 30 }, byId.get('u1'))).toBe(30);
    expect(gramsOf({ name: 'x', amount: 1, unit: 'bunch' }, byId.get('u1'))).toBeNull();
    expect(gramsOf({ name: 'x', grams: 5 }, undefined)).toBe(5);
  });
  it('sums per portion and per 100 g and lists what was left out', () => {
    const n = recipeNutrition(data(), (id) => byId.get(id));
    // tofu 400 g + onion 110 g + soy sauce 32 g = 542 g for 2 servings
    expect(n.grams).toBe(542);
    expect(n.gramsPerPortion).toBe(271);
    expect(roundNutrient(n.perPortion.kcal!)).toBe(318);
    expect(n.per100g.protein).toBeCloseTo(((400 * 17 + 110 * 1.1 + 32 * 8) / 542), 5);
    expect(n.unmatched.map((i) => i.name)).toEqual([{ en: 'Salt' }]);
    expect(n.counted).toBe(3);
    expect(n.coverage.kcal).toBe(1);
    expect(percentOfIntake('kcal', 500)).toBe(25);
    expect(percentOfIntake('fibre', 5)).toBeNull();
  });
  it('reports partial coverage when a food has no value', () => {
    const n = recipeNutrition(data({ groups: [{ items: [{ name: 'Garlic', amount: 10, unit: 'g', food: 'u6' }, { name: 'Tofu', amount: 90, unit: 'g', food: 'u1' }] }] }), (id) => byId.get(id));
    expect(n.coverage.b12).toBeCloseTo(0.9);
  });
  it('finds foods by name in both languages', () => {
    expect(searchFoods('firm tofu', foods)[0].food.id).toBe('u1');
    expect(searchFoods('Zwiebeln', foods)[0].food.id).toBe('u2');
    expect(searchFoods('onion', foods)[0].food.id).toBe('u2');
    expect(searchFoods('Hackfleisch', foods)[0].food.id).toBe('u4');
    expect(bestFood(['red onion'], foods)?.id).toBe('u2');
    expect(bestFood(['dragon fruit'], foods)).toBeUndefined();
  });
  it('reads members’ foods', () => {
    const f = foodFromCustom({ id: 'fabc', name: { de: 'Sojadrink' }, nutrients: { kcal: 39, b12: 0.38 }, portions: { cup: 250 }, diet: 'VEGLH' });
    expect(f.name.en).toBe('Sojadrink');
    expect(f.per100.b12).toBe(0.38);
    expect(f.custom).toBe(true);
  });
});

describe('recipe changes', () => {
  it('lists ingredient changes, servings and times', () => {
    const before = data();
    const after = data({ servings: 4, prepMin: 15 });
    after.groups = [
      { items: [{ name: { de: 'Tofu', en: 'Tofu' }, amount: 600, unit: 'g', food: 'u1' }, { name: { en: 'Chili flakes' }, amount: 1, unit: 'tsp' }] },
      { items: [{ name: { en: 'Soy sauce' }, amount: 2, unit: 'tbsp', food: 'u3' }, { name: { de: 'Salz' } }] },
    ];
    const changes = diffRecipes(before, after);
    expect(changes).toContainEqual({ kind: 'servings', from: 2, to: 4 });
    expect(changes).toContainEqual({ kind: 'time', which: 'prep', from: 10, to: 15 });
    expect(changes.find((c) => c.kind === 'amount')).toMatchObject({ from: { amount: 400, unit: 'g' }, to: { amount: 600, unit: 'g' } });
    expect(changes.filter((c) => c.kind === 'added').map((c) => (c.kind === 'added' ? c.item.name : null))).toEqual([{ en: 'Chili flakes' }, { de: 'Salz' }]);
    expect(changes.filter((c) => c.kind === 'removed').length).toBe(2); // onion, and "Salt" (now only in German)
  });
  it('aligns steps so an inserted step is just "added"', () => {
    const before = data();
    const after = data({ steps: [{ en: 'Dice the tofu.' }, { en: 'Press the tofu.' }, { en: 'Fry the onion.' }, { en: 'Add everything and stir.' }] });
    expect(diffRecipes(before, after).filter((c) => c.kind === 'step')).toEqual([
      { kind: 'step', change: 'added', n: 2 },
      { kind: 'step', change: 'changed', n: 4 },
    ]);
    const shorter = data({ steps: [{ en: 'Dice the tofu.' }, { en: 'Add everything.' }] });
    expect(diffRecipes(before, shorter).filter((c) => c.kind === 'step')).toEqual([{ kind: 'step', change: 'removed', n: 2 }]);
    expect(diffRecipes(before, data())).toEqual([]);
  });
  it('treats text kept in one language as unchanged', () => {
    const before = data({ steps: [{ de: 'Würfeln.', en: 'Dice.' }] });
    const after = data({ steps: [{ en: 'Dice.' }] });
    expect(diffRecipes(before, after).filter((c) => c.kind === 'step')).toEqual([]);
  });
});

describe('recipe import', () => {
  const answer = `Here you go:
\`\`\`json
{
  "format": "moleats.recipe.v1",
  "status": "ok",
  "recipe": {
    "title": {"de": "Mapo Tofu", "en": "Mapo tofu"},
    "description": {"de": "Scharf.", "en": "Spicy."},
    "course": "main", "cuisines": ["Chinese", "Sichuan"], "tags": ["spicy", "weird"],
    "conceptKey": "Mapo_tofu", "servings": "4", "prepMin": 15, "cookMin": 20,
    "sourceUrl": "https://example.org/mapo",
    "diet": {"vegan": "yes", "vegetarian": "yes", "gluten_free": "unknown", "halal": "maybe"}
  },
  "groups": [
    {"title": null, "items": [
      {"amount": "1 1/2", "unit": "EL", "name": {"de": "Sojasauce", "en": "Soy sauce"}, "generic": "soy sauce", "grams": 24, "wiki": "Soy sauce"},
      {"amount": 400, "unit": "g", "name": {"de": "Seidentofu", "en": "Silken tofu"}, "note": {"de": "gewürfelt", "en": "diced"}, "generic": "tofu, silken"},
      {"amount": 1, "unit": "Messerspitze", "name": {"de": "Zimt", "en": "Cinnamon"}},
      {"amount": 2, "unit": "dl", "name": {"de": "Brühe", "en": "Stock"}},
      {"amount": null, "unit": "", "name": {"de": "Salz", "en": "Salt"}}
    ]}
  ],
  "steps": [{"de": "Tofu würfeln.", "en": "Dice the tofu."}, "Serve.",]
}
\`\`\``;
  it('reads the recipe with tolerant parsing', () => {
    const r = parseRecipeAnswer(answer);
    expect(r.problem).toBeUndefined();
    expect(r.recipe.title).toEqual({ de: 'Mapo Tofu', en: 'Mapo tofu' });
    expect(r.recipe.cuisines).toEqual(['chinese']);
    expect(r.recipe.tags).toEqual(['spicy']);
    expect(r.recipe.conceptKey).toBe('Mapo tofu');
    expect(r.recipe.diet).toEqual({ vegan: 'yes', vegetarian: 'yes' });
    expect(r.data.servings).toBe(4);
    expect(r.data.cookMin).toBe(20);
    const items = r.data.groups[0].items;
    expect(items[0]).toMatchObject({ amount: 1.5, unit: 'tbsp', generic: 'soy sauce', grams: 24, wiki: 'Soy sauce' });
    expect(items[2]).toMatchObject({ amount: 1, note: { de: 'Messerspitze', en: 'Messerspitze' } });
    expect(items[2].unit).toBeUndefined();
    expect(items[3]).toMatchObject({ amount: 200, unit: 'ml' });
    expect(items[4].amount).toBeUndefined();
    expect(r.data.steps).toEqual([{ de: 'Tofu würfeln.', en: 'Dice the tofu.' }, { en: 'Serve.' }]);
    expect(r.notices).toContainEqual({ code: 'json_repaired' });
    expect(r.notices).toContainEqual({ code: 'units_unknown', n: 1 });
  });
  it('reports problems', () => {
    expect(parseRecipeAnswer('no json here').problem).toBe('no_data');
    expect(parseRecipeAnswer('{"format": "moleats.menu.v1", "dishes": []}')).toMatchObject({ problem: 'wrong_type', otherType: 'menu' });
    expect(parseRecipeAnswer('{"format": "moleats.recipe.v1", "status": "not_a_recipe"}').problem).toBe('not_a_recipe');
    expect(parseRecipeAnswer('{"format": "moleats.recipe.v1", "recipe": {"title": "X"}, "groups": []}').problem).toBe('no_ingredients');
    expect(parseRecipeAnswer('{"format": "moleats.recipe.v1", "recipe": {"title": "X"}, "groups": [{"items": [{"name": "Salt"}]}]}').notices).toContainEqual({ code: 'servings_missing' });
  });
});

describe('recipe form draft', () => {
  const recipe: Recipe = {
    id: 'mapo-tofu-abc123',
    title: { de: 'Mapo-Tofu', en: 'Mapo tofu' },
    description: { en: 'Spicy.' },
    cuisines: ['chinese'],
    course: 'main',
    diet: { vegan: 'yes' },
    version: 2,
  };
  const stored: RecipeData = {
    servings: 4,
    cookMin: 20,
    groups: [
      {
        items: [
          { name: { de: 'Tofu', en: 'Tofu' }, amount: 400, unit: 'g', food: 'u1', wiki: 'Tofu' },
          { name: { de: 'Spinat', en: 'Spinach' }, amount: 2, unit: 'handful', grams: 60, wiki: 'Spinach' },
          { name: 'Eier', amount: 2, unit: 'piece' },
        ],
      },
    ],
    steps: [{ de: 'Würfeln.', en: 'Dice.' }, 'Servieren.'],
  };
  const noDiet = { vegan: 'unknown', vegetarian: 'unknown', gluten_free: 'unknown', lactose_free: 'unknown', halal: 'unknown' } as const;

  it('gives back the stored recipe when nothing was changed', () => {
    const d = draftFromRecipe(recipe, stored, 'de');
    expect(d.title.text).toBe('Mapo-Tofu');
    expect(d.description.text).toBe('Spicy.'); // falls back to the other language
    expect(d.groups[0].items[2].unit).toBe(''); // "piece" = no unit
    const p = draftToPayload(d, 'de', { ...noDiet, ...d.diet });
    if ('problem' in p) throw new Error(p.problem);
    expect(p.recipe.title).toEqual(recipe.title);
    expect(p.recipe.description).toEqual({ en: 'Spicy.' });
    expect(p.recipe.diet).toEqual({ vegan: 'yes' });
    expect(p.data.steps).toEqual(stored.steps);
    expect(p.data.groups[0].items[0]).toEqual(stored.groups[0].items[0]);
    expect(p.data.groups[0].items[1]).toMatchObject({ grams: 60, wiki: 'Spinach' });
    expect(p.data.groups[0].items[2]).toEqual({ name: 'Eier', amount: 2 });
  });

  it('sends edited texts in the writer language and adjusts weights and links', () => {
    const d = draftFromRecipe(recipe, stored, 'en');
    d.title.text = 'Mapo tofu, extra hot';
    const [tofu, spinach] = d.groups[0].items;
    tofu.name.text = 'Smoked tofu'; // renamed: the Wikipedia link goes
    spinach.amount = '3'; // the estimate scales with the amount
    d.steps[1].text = 'Serve with rice.';
    let p = draftToPayload(d, 'en', { ...noDiet });
    if ('problem' in p) throw new Error(p.problem);
    expect(p.recipe.title).toBe('Mapo tofu, extra hot');
    expect(p.data.groups[0].items[0]).toEqual({ name: 'Smoked tofu', amount: 400, unit: 'g', food: 'u1' });
    expect(p.data.groups[0].items[1].grams).toBe(90);
    expect(p.data.steps).toEqual([{ de: 'Würfeln.', en: 'Dice.' }, 'Serve with rice.']);
    expect(p.recipe.diet).toBeNull();
    spinach.unit = 'pack'; // another unit: the estimate no longer fits
    p = draftToPayload(d, 'en', { ...noDiet });
    if ('problem' in p) throw new Error(p.problem);
    expect(p.data.groups[0].items[1].grams).toBeUndefined();
  });

  it('reports what is missing', () => {
    const d = emptyRecipeDraft();
    expect(draftToPayload(d, 'en', { ...noDiet })).toEqual({ problem: 'title' });
    d.title.text = 'Toast';
    expect(draftToPayload(d, 'en', { ...noDiet })).toEqual({ problem: 'ingredients' });
    d.groups[0].items[0].name.text = 'Bread';
    d.groups[0].items[0].amount = 'two';
    expect(draftToPayload(d, 'en', { ...noDiet })).toMatchObject({ problem: 'amount', at: d.groups[0].items[0].key });
    d.groups[0].items[0].amount = '1 1/2';
    expect(draftToPayload(d, 'en', { ...noDiet })).toEqual({ problem: 'steps' });
    d.steps[0].text = 'Toast it.';
    const p = draftToPayload(d, 'en', { ...noDiet, vegan: 'yes' });
    if ('problem' in p) throw new Error(p.problem);
    expect(p.data).toEqual({ servings: 2, groups: [{ items: [{ name: 'Bread', amount: 1.5 }] }], steps: ['Toast it.'] });
    expect(p.recipe).toMatchObject({ course: null, conceptKey: null, diet: { vegan: 'yes' } });
  });

  it('takes an imported recipe with both languages', () => {
    const imp = parseRecipeAnswer(
      '{"format":"moleats.recipe.v1","recipe":{"title":{"de":"Suppe","en":"Soup"},"servings":3},"groups":[{"items":[{"name":{"de":"Karotte","en":"Carrot"},"amount":2,"generic":"carrots, raw","grams":120}]}],"steps":[{"de":"Kochen.","en":"Cook."}]}',
    );
    const d = draftFromImport(imp, 'de');
    expect(d.title.text).toBe('Suppe');
    expect(d.groups[0].items[0]).toMatchObject({ amount: '2', generic: 'carrots, raw', grams: 120, foodPicked: false });
    const p = draftToPayload(d, 'de', { ...noDiet });
    if ('problem' in p) throw new Error(p.problem);
    expect(p.recipe.title).toEqual({ de: 'Suppe', en: 'Soup' });
    expect(p.data.groups[0].items[0]).toEqual({ name: { de: 'Karotte', en: 'Carrot' }, amount: 2, grams: 120 });
    expect(amountInput(1.5, 'de')).toBe('1,5');
  });
});

describe('recipe prompt and estimated amounts', () => {
  it('asks for an amount and a weight for every ingredient', () => {
    const p = recipePrompt('');
    expect(p).toContain('EVERY ingredient needs one');
    expect(p).toContain('"grams": REQUIRED for every ingredient');
    expect(p).toContain('"estimated": true');
  });

  it('converts a recipe from the same chat unless a web page is given', () => {
    expect(recipePrompt('')).toContain('the recipe from earlier in this conversation');
    const web = recipePrompt('https://example.org/udon');
    expect(web).toContain('https://example.org/udon');
    expect(web).not.toContain('earlier in this conversation');
  });

  it('lists estimated amounts and ingredients without weight', () => {
    const r = parseRecipeAnswer(
      JSON.stringify({
        format: 'moleats.recipe.v1',
        recipe: { title: 'Udon', servings: 2 },
        groups: [
          {
            items: [
              { name: { de: 'Tofu', en: 'Tofu' }, amount: 200, unit: 'g', grams: 200, estimated: true, generic: 'tofu, firm' },
              { name: { de: 'Udon-Nudeln', en: 'Udon noodles' }, amount: 250, unit: 'g', grams: 250, estimated: true },
              { name: { de: 'Salz', en: 'Salt' }, amount: null, grams: 3 },
              { name: { de: 'Sesam', en: 'Sesame' }, amount: null },
            ],
          },
        ],
        steps: ['Cook.'],
      }),
    );
    expect(r.notices).toContainEqual({ code: 'estimated', names: [{ de: 'Tofu', en: 'Tofu' }, { de: 'Udon-Nudeln', en: 'Udon noodles' }] });
    expect(r.notices).toContainEqual({ code: 'no_weight', names: [{ de: 'Sesam', en: 'Sesame' }] });
    // salt "to taste" with a weight estimate still counts for nutrition
    const salt = r.data.groups[0].items[2];
    expect(salt.amount).toBeUndefined();
    expect(gramsOf(salt, foodsFromCatalog(catalog)[0])).toBe(3);
  });
});

describe('nutrition of a planned week', async () => {
  const { weekNutrition, intakeFlags } = await import('./domain/nutrition');
  const result = (kcal: number, protein: number, counted = 3, total = 3) =>
    ({ perPortion: { kcal, protein }, per100g: {}, coverage: {}, grams: 500, gramsPerPortion: 250, unmatched: [], noAmount: [], counted, total }) as never;
  const byId: Record<string, unknown> = { soup: result(400, 20), curry: result(700, 25, 4, 5), nothing: result(0, 0, 0, 3) };
  const days = ['2026-12-21', '2026-12-22', '2026-12-23'];
  const w = weekNutrition(
    [
      { date: '2026-12-21', recipeId: 'soup' },
      { date: '2026-12-21', recipeId: 'curry' },
      { date: '2026-12-22', recipeId: 'soup' },
      { date: '2026-12-22' }, // free text
      { date: '2026-12-23', recipeId: 'nothing' },
      { date: '2026-12-30', recipeId: 'soup' }, // another week
    ],
    days,
    (id) => (byId[id] as never) ?? null,
  );
  it('adds one portion per meal and day', () => {
    expect(w.days.map((d) => d.perPerson.kcal ?? null)).toEqual([1100, 400, null]);
    expect(w.days.map((d) => [d.meals, d.counted])).toEqual([[2, 2], [2, 1], [1, 0]]);
  });
  it('averages over the days with data and counts what is missing', () => {
    expect(w.countedDays).toBe(2);
    expect(w.avg.kcal).toBe(750);
    expect(w.avg.protein).toBe(32.5);
    expect([w.meals, w.counted, w.uncounted, w.partial]).toEqual([5, 3, 2, 1]);
  });
  it('flags nutrients far from the reference intake', () => {
    const f = intakeFlags({ kcal: 2600, protein: 20, salt: 5, b12: 0.5, vitC: 100 });
    expect(f.high.map((x) => x.key)).toEqual(['kcal']);
    expect(f.low.map((x) => x.key)).toEqual(['b12', 'protein']);
  });
});
