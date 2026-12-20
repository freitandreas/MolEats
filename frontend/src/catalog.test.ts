import { describe, expect, it } from 'vitest';
import raw from '../public/nutrition/foods.json?raw';
import { bestFood, foodsFromCatalog, gramsOf, type CatalogFile } from './domain/nutrition';

// The real catalog (public/nutrition/foods.json, built by tools/build-nutrition.mjs).
const file = JSON.parse(raw) as CatalogFile;
const foods = foodsFromCatalog(file);
const match = (...names: string[]) => bestFood(names, foods)?.name.en;

describe('nutrition catalog', () => {
  it('has the nutrient keys the app knows, with sane values', () => {
    expect(file.keys.slice(0, 3)).toEqual(['kcal', 'protein', 'fat']);
    expect(foods.length).toBeGreaterThan(800);
    for (const f of foods) {
      expect(f.per100.kcal, f.name.en).toBeGreaterThanOrEqual(0);
      expect(f.per100.kcal, f.name.en).toBeLessThan(950);
      expect(f.diet, f.name.en).toMatch(/^[VEGgLHh]*$/);
    }
  });

  it('matches everyday ingredient names in English and German', () => {
    expect(match('red onion')).toBe('Onion');
    expect(match('Zwiebeln')).toBe('Onion');
    expect(match('garlic cloves')).toBe('Garlic');
    expect(match('Knoblauch')).toBe('Garlic');
    expect(match('soy sauce')).toBe('Soy sauce');
    expect(match('Sojasauce')).toBe('Soy sauce');
    expect(match('vegetable broth')).toBe('Vegetable stock');
    expect(match('Gemüsebrühe')).toBe('Vegetable stock');
    expect(match('brown sugar')).toBe('Brown sugar');
    expect(match('Zucker')).toBe('Sugar');
    expect(match('olive oil')).toBe('Olive oil');
    expect(match('extra virgin olive oil')).toBe('Olive oil');
    expect(match('Spinat')).toBe('Spinach');
    expect(match('eggs')).toBe('Egg');
    expect(match('Butter')).toBe('Butter');
  });

  it('knows typical portion weights', () => {
    const garlic = foods.find((f) => f.name.en === 'Garlic')!;
    const egg = foods.find((f) => f.name.en === 'Egg')!;
    expect(gramsOf({ name: 'x', amount: 2, unit: 'clove' }, garlic)).toBeGreaterThan(4);
    expect(gramsOf({ name: 'x', amount: 2, unit: 'clove' }, garlic)).toBeLessThan(12);
    expect(gramsOf({ name: 'x', amount: 1 }, egg)).toBeGreaterThan(40);
    expect(gramsOf({ name: 'x', amount: 1 }, egg)).toBeLessThan(65);
  });
});
