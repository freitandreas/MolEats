/** Labels for keys stored in the data. Unknown keys are shown capitalised (see i18n label()). */
type Labels = Record<string, { en: string; de: string }>;

export const CUISINES: Labels = {
  austrian: { en: 'Austrian', de: 'Österreichisch' },
  burger: { en: 'Burger', de: 'Burger' },
  chinese: { en: 'Chinese', de: 'Chinesisch' },
  georgian: { en: 'Georgian', de: 'Georgisch' },
  greek: { en: 'Greek', de: 'Griechisch' },
  indian: { en: 'Indian', de: 'Indisch' },
  indonesian: { en: 'Indonesian', de: 'Indonesisch' },
  italian: { en: 'Italian', de: 'Italienisch' },
  japanese: { en: 'Japanese', de: 'Japanisch' },
  korean: { en: 'Korean', de: 'Koreanisch' },
  kurdish: { en: 'Kurdish', de: 'Kurdisch' },
  mexican: { en: 'Mexican', de: 'Mexikanisch' },
  nepalese: { en: 'Nepalese', de: 'Nepalesisch' },
  persian: { en: 'Persian', de: 'Persisch' },
  thai: { en: 'Thai', de: 'Thailändisch' },
  turkish: { en: 'Turkish', de: 'Türkisch' },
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

export const DIET_LABELS: Labels = {
  vegan: { en: 'Vegan', de: 'Vegan' },
  vegetarian: { en: 'Vegetarian', de: 'Vegetarisch' },
  gluten_free: { en: 'Gluten-free', de: 'Glutenfrei' },
  lactose_free: { en: 'Lactose-free', de: 'Laktosefrei' },
  halal: { en: 'Halal', de: 'Halal' },
};

/** Vienna postcodes 1010–1230 → district number and name. */
export const DISTRICTS: Record<number, string> = {
  1: 'Innere Stadt', 2: 'Leopoldstadt', 3: 'Landstraße', 4: 'Wieden', 5: 'Margareten', 6: 'Mariahilf',
  7: 'Neubau', 8: 'Josefstadt', 9: 'Alsergrund', 10: 'Favoriten', 11: 'Simmering', 12: 'Meidling',
  13: 'Hietzing', 14: 'Penzing', 15: 'Rudolfsheim-Fünfhaus', 16: 'Ottakring', 17: 'Hernals', 18: 'Währing',
  19: 'Döbling', 20: 'Brigittenau', 21: 'Floridsdorf', 22: 'Donaustadt', 23: 'Liesing',
};

export function districtOf(postcode: string | number | undefined): number | null {
  const m = /^1(\d\d)0$/.exec(String(postcode ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  return DISTRICTS[n] ? n : null;
}

export const districtLabel = (n: number) => `${n}. ${DISTRICTS[n] ?? ''}`.trim();
