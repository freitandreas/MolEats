/**
 * Supermarket aisles: how ingredients are grouped in the pantry picker and how products are grouped
 * for prices. Catalog foods get theirs from the USDA food category; products from a receipt get one
 * from the assistant (household goods have no food).
 */
export const AISLES = [
  'veg',
  'fruit',
  'bread',
  'grains',
  'legumes',
  'dairy',
  'meat',
  'fish',
  'nuts',
  'spices',
  'oils',
  'sauces',
  'sweets',
  'drinks',
  'frozen',
  'household',
  'other',
] as const;
export type Aisle = (typeof AISLES)[number];

/** USDA SR Legacy food_category.csv id → aisle. */
const USDA_AISLE: Record<number, Aisle> = {
  1: 'dairy',
  2: 'spices',
  4: 'oils',
  5: 'meat',
  6: 'sauces',
  7: 'meat',
  8: 'grains',
  9: 'fruit',
  10: 'meat',
  11: 'veg',
  12: 'nuts',
  13: 'meat',
  14: 'drinks',
  15: 'fish',
  16: 'legumes',
  17: 'meat',
  18: 'bread',
  19: 'sweets',
  20: 'grains',
  23: 'sweets',
  28: 'drinks',
};

export const aisleOfGroup = (group: number | undefined): Aisle => (group && USDA_AISLE[group]) || 'other';

export const isAisle = (v: unknown): v is Aisle => typeof v === 'string' && (AISLES as readonly string[]).includes(v);
