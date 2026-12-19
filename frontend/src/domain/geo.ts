import type { Lang } from '../types';

/** Places without a country are from the starting list (all in Vienna). */
export const DEFAULT_COUNTRY = 'AT';

const names = new Map<string, Intl.DisplayNames>();
/** "AT" → "Austria" / "Österreich" (the browser knows all country names). */
export function countryName(code: string | undefined, lang: Lang): string {
  if (!code) return '';
  let dn = names.get(lang);
  if (!dn) {
    try {
      dn = new Intl.DisplayNames([lang === 'de' ? 'de-AT' : 'en-GB'], { type: 'region' });
    } catch {
      return code;
    }
    names.set(lang, dn);
  }
  try {
    return dn.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

const EURO = 'AT DE IT FR ES PT NL BE LU IE FI GR SK SI EE LV LT MT CY HR BG'.split(' ');
const CURRENCY: Record<string, string> = {
  GB: '£', US: '$', CA: '$', AU: '$', NZ: '$', MX: '$', SG: '$', HK: '$', TW: '$', CL: '$', AR: '$', CO: '$',
  CH: 'CHF', JP: '¥', CN: '¥', KR: '₩', IN: '₹', TR: '₺', TH: '฿', VN: '₫', PH: '₱', IL: '₪', UA: '₴', RU: '₽',
  PL: 'zł', CZ: 'Kč', HU: 'Ft', SE: 'kr', NO: 'kr', DK: 'kr', IS: 'kr', BR: 'R$', ZA: 'R', ID: 'Rp', MY: 'RM',
  NG: '₦', EG: 'E£', GE: '₾', RO: 'lei', RS: 'дин', BA: 'KM', AE: 'AED', SA: 'SAR', MA: 'MAD',
};

/** Price level as symbols of the local currency: "€€", "££", "¥¥". */
export function priceSymbol(country: string | undefined): string {
  const c = (country || DEFAULT_COUNTRY).toUpperCase();
  if (EURO.includes(c)) return '€';
  return CURRENCY[c] ?? '€';
}

/** ISO 4217 code of the local currency (default for menu prices). */
const CURRENCY_CODE: Record<string, string> = {
  GB: 'GBP', US: 'USD', CA: 'CAD', AU: 'AUD', NZ: 'NZD', MX: 'MXN', SG: 'SGD', HK: 'HKD', TW: 'TWD', CL: 'CLP', AR: 'ARS',
  CO: 'COP', CH: 'CHF', LI: 'CHF', JP: 'JPY', CN: 'CNY', KR: 'KRW', IN: 'INR', TR: 'TRY', TH: 'THB', VN: 'VND', PH: 'PHP',
  IL: 'ILS', UA: 'UAH', RU: 'RUB', PL: 'PLN', CZ: 'CZK', HU: 'HUF', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', BR: 'BRL',
  ZA: 'ZAR', ID: 'IDR', MY: 'MYR', NG: 'NGN', EG: 'EGP', GE: 'GEL', RO: 'RON', RS: 'RSD', BA: 'BAM', AE: 'AED', SA: 'SAR',
  MA: 'MAD',
};
export function currencyCode(country: string | undefined): string {
  const c = (country || DEFAULT_COUNTRY).toUpperCase();
  return EURO.includes(c) ? 'EUR' : (CURRENCY_CODE[c] ?? 'EUR');
}

export const isEuro = (country: string | undefined) => EURO.includes((country || DEFAULT_COUNTRY).toUpperCase());

/** Key for grouping places by city: "AT|Wien". */
export const cityKey = (country: string | undefined, city: string | undefined) =>
  city ? `${(country || DEFAULT_COUNTRY).toUpperCase()}|${city.trim()}` : '';
