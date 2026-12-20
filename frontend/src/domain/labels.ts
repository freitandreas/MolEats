/** Labels for keys stored in the data. Unknown keys are shown capitalised (see i18n label()). */
type Labels = Record<string, { en: string; de: string }>;

export const CUISINES: Labels = {
  african: { en: 'African', de: 'Afrikanisch' },
  american: { en: 'American', de: 'Amerikanisch' },
  arab: { en: 'Arabic', de: 'Arabisch' },
  asian: { en: 'Asian', de: 'Asiatisch' },
  austrian: { en: 'Austrian', de: 'Österreichisch' },
  balkan: { en: 'Balkan', de: 'Balkan' },
  barbecue: { en: 'Barbecue', de: 'Barbecue' },
  brazilian: { en: 'Brazilian', de: 'Brasilianisch' },
  burger: { en: 'Burger', de: 'Burger' },
  cafe: { en: 'Café', de: 'Café' },
  caribbean: { en: 'Caribbean', de: 'Karibisch' },
  chinese: { en: 'Chinese', de: 'Chinesisch' },
  ethiopian: { en: 'Ethiopian', de: 'Äthiopisch' },
  french: { en: 'French', de: 'Französisch' },
  georgian: { en: 'Georgian', de: 'Georgisch' },
  german: { en: 'German', de: 'Deutsch' },
  greek: { en: 'Greek', de: 'Griechisch' },
  hungarian: { en: 'Hungarian', de: 'Ungarisch' },
  ice_cream: { en: 'Ice cream', de: 'Eis' },
  indian: { en: 'Indian', de: 'Indisch' },
  indonesian: { en: 'Indonesian', de: 'Indonesisch' },
  international: { en: 'International', de: 'International' },
  italian: { en: 'Italian', de: 'Italienisch' },
  japanese: { en: 'Japanese', de: 'Japanisch' },
  korean: { en: 'Korean', de: 'Koreanisch' },
  kurdish: { en: 'Kurdish', de: 'Kurdisch' },
  lebanese: { en: 'Lebanese', de: 'Libanesisch' },
  malaysian: { en: 'Malaysian', de: 'Malaysisch' },
  mediterranean: { en: 'Mediterranean', de: 'Mediterran' },
  mexican: { en: 'Mexican', de: 'Mexikanisch' },
  middle_eastern: { en: 'Middle Eastern', de: 'Orientalisch' },
  nepalese: { en: 'Nepalese', de: 'Nepalesisch' },
  persian: { en: 'Persian', de: 'Persisch' },
  peruvian: { en: 'Peruvian', de: 'Peruanisch' },
  polish: { en: 'Polish', de: 'Polnisch' },
  portuguese: { en: 'Portuguese', de: 'Portugiesisch' },
  sandwich: { en: 'Sandwiches', de: 'Sandwiches' },
  seafood: { en: 'Seafood', de: 'Fisch & Meeresfrüchte' },
  spanish: { en: 'Spanish', de: 'Spanisch' },
  steak: { en: 'Steak', de: 'Steak' },
  syrian: { en: 'Syrian', de: 'Syrisch' },
  taiwanese: { en: 'Taiwanese', de: 'Taiwanesisch' },
  thai: { en: 'Thai', de: 'Thailändisch' },
  tibetan: { en: 'Tibetan', de: 'Tibetisch' },
  turkish: { en: 'Turkish', de: 'Türkisch' },
  ukrainian: { en: 'Ukrainian', de: 'Ukrainisch' },
  vietnamese: { en: 'Vietnamese', de: 'Vietnamesisch' },
  viennese: { en: 'Viennese', de: 'Wienerisch' },
  wuerstelstand: { en: 'Sausage stand', de: 'Würstelstand' },
};

export const TAGS: Labels = {
  cash_only: { en: 'Cash only', de: 'Nur Barzahlung' },
  book_ahead: { en: 'Book ahead', de: 'Reservieren empfohlen' },
  no_reservations: { en: 'No reservations', de: 'Keine Reservierung' },
  takeaway: { en: 'Takeaway', de: 'Zum Mitnehmen' },
  open_late: { en: 'Open late', de: 'Lange offen' },
  dinner_only: { en: 'Dinner only', de: 'Nur abends' },
  lunch_spot: { en: 'Lunch spot', de: 'Mittagslokal' },
  all_you_can_eat: { en: 'All you can eat', de: 'All you can eat' },
};

/** Recipe tags (keys stored in Recipes.tags). */
export const RECIPE_TAGS: Labels = {
  one_pot: { en: 'One pot', de: 'Ein Topf' },
  meal_prep: { en: 'Meal prep', de: 'Zum Vorkochen' },
  budget: { en: 'Budget', de: 'Günstig' },
  spicy: { en: 'Spicy', de: 'Scharf' },
  baking: { en: 'Baking', de: 'Backen' },
  party: { en: 'For guests', de: 'Für Gäste' },
  comfort: { en: 'Comfort food', de: 'Soulfood' },
  kid_friendly: { en: 'Kid-friendly', de: 'Kinderfreundlich' },
};

export const RECIPE_COURSE_LABELS: Labels = {
  breakfast: { en: 'Breakfast', de: 'Frühstück' },
  starter: { en: 'Starter', de: 'Vorspeise' },
  main: { en: 'Main', de: 'Hauptspeise' },
  side: { en: 'Side', de: 'Beilage' },
  dessert: { en: 'Dessert', de: 'Dessert' },
  snack: { en: 'Snack', de: 'Snack' },
  drink: { en: 'Drink', de: 'Getränk' },
  basic: { en: 'Basics (sauces, doughs)', de: 'Grundrezept (Saucen, Teige)' },
};

/** Units: short label after an amount, singular/plural where it matters. */
export const UNIT_LABELS: Record<string, { en: string; de: string; enPl?: string; dePl?: string }> = {
  g: { en: 'g', de: 'g' },
  kg: { en: 'kg', de: 'kg' },
  ml: { en: 'ml', de: 'ml' },
  l: { en: 'l', de: 'l' },
  tsp: { en: 'tsp', de: 'TL' },
  tbsp: { en: 'tbsp', de: 'EL' },
  cup: { en: 'cup', de: 'Tasse', enPl: 'cups', dePl: 'Tassen' },
  pinch: { en: 'pinch', de: 'Prise', enPl: 'pinches', dePl: 'Prisen' },
  piece: { en: '', de: '' },
  clove: { en: 'clove', de: 'Zehe', enPl: 'cloves', dePl: 'Zehen' },
  slice: { en: 'slice', de: 'Scheibe', enPl: 'slices', dePl: 'Scheiben' },
  can: { en: 'can', de: 'Dose', enPl: 'cans', dePl: 'Dosen' },
  bunch: { en: 'bunch', de: 'Bund', enPl: 'bunches', dePl: 'Bund' },
  stalk: { en: 'stalk', de: 'Stange', enPl: 'stalks', dePl: 'Stangen' },
  leaf: { en: 'leaf', de: 'Blatt', enPl: 'leaves', dePl: 'Blätter' },
  sprig: { en: 'sprig', de: 'Zweig', enPl: 'sprigs', dePl: 'Zweige' },
  handful: { en: 'handful', de: 'Handvoll', enPl: 'handfuls', dePl: 'Handvoll' },
  pack: { en: 'pack', de: 'Packung', enPl: 'packs', dePl: 'Packungen' },
};

export const DIET_LABELS: Labels = {
  vegan: { en: 'Vegan', de: 'Vegan' },
  vegetarian: { en: 'Vegetarian', de: 'Vegetarisch' },
  gluten_free: { en: 'Gluten-free', de: 'Glutenfrei' },
  lactose_free: { en: 'Lactose-free', de: 'Laktosefrei' },
  halal: { en: 'Halal', de: 'Halal' },
};

/** Vienna postcodes 1010–1230 → district number and name (only for places in Vienna, see districtOf). */
export const DISTRICTS: Record<number, string> = {
  1: 'Innere Stadt', 2: 'Leopoldstadt', 3: 'Landstraße', 4: 'Wieden', 5: 'Margareten', 6: 'Mariahilf',
  7: 'Neubau', 8: 'Josefstadt', 9: 'Alsergrund', 10: 'Favoriten', 11: 'Simmering', 12: 'Meidling',
  13: 'Hietzing', 14: 'Penzing', 15: 'Rudolfsheim-Fünfhaus', 16: 'Ottakring', 17: 'Hernals', 18: 'Währing',
  19: 'Döbling', 20: 'Brigittenau', 21: 'Floridsdorf', 22: 'Donaustadt', 23: 'Liesing',
};

export function districtOf(postcode: string | number | undefined, country?: string, city?: string): number | null {
  if (country && country.toUpperCase() !== 'AT') return null;
  if (city && !/^(wien|vienna)$/i.test(city.trim())) return null;
  const m = /^1(\d\d)0$/.exec(String(postcode ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  return DISTRICTS[n] ? n : null;
}

export const districtLabel = (n: number) => `${n}. ${DISTRICTS[n] ?? ''}`.trim();
