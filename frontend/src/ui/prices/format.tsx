import { packOf, productName, type Per, type PriceRow, type Product, type Store } from '../../domain/prices';
import { formatDecimal, lang, locale, t } from '../../i18n';

export function money(n: number, currency: string): string {
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

export const perText = (per: Per) => t(`prices.per.${per}`);

/** "9,16 €/kg" */
export const unitText = (unitPrice: number, per: Per, currency: string) => `${money(unitPrice, currency)}${perText(per)}`;

export function packText(p: Pick<Product, 'size' | 'unit' | 'loose'>): string {
  if (p.loose) return t('prices.loose');
  const pack = packOf(p);
  return pack ? `${formatDecimal(pack.amount)} ${t(`prices.unit.${pack.unit}`)}` : '';
}

export const productTitle = (p: Pick<Product, 'name'>) => productName(p, lang.value);
export const productSub = (p: Product) => [p.brand, packText(p)].filter(Boolean).join(' · ');

/** "BILLA · Neubaugasse 1, Wien" */
export function storeText(s: Pick<Store, 'chain' | 'branch' | 'address' | 'city'>): string {
  const where = [s.address || s.branch, s.city].filter(Boolean).join(', ');
  return where ? `${s.chain} · ${where}` : s.chain;
}

export function pctText(change: number): string {
  return new Intl.NumberFormat(locale(), { style: 'percent', signDisplay: 'always', maximumFractionDigits: Math.abs(change) < 0.1 ? 1 : 0 }).format(change);
}

/** Price went up (↑, warm) or down (↓, green): arrow and text, never colour alone. */
export function ChangeBadge({ change }: { change: number }) {
  const up = change > 0;
  return (
    <span class={`change-badge ${up ? 'is-up' : 'is-down'}`} title={t(up ? 'prices.dearer' : 'prices.cheaper')}>
      <span aria-hidden="true">{up ? '↑' : '↓'}</span> {pctText(change)}
    </span>
  );
}

/** "2 × 2,29 €" or "0,834 kg × 1,99 €/kg" */
export function qtyText(row: Pick<PriceRow, 'qty' | 'price' | 'currency'>, loose: boolean | undefined): string {
  return loose
    ? `${formatDecimal(row.qty)} kg × ${money(row.price, row.currency)}${perText('kg')}`
    : `${formatDecimal(row.qty)} × ${money(row.price, row.currency)}`;
}

/** Chart colours: a fixed slot per chain (alphabetical among all known chains), never by rank. */
export const SERIES_SLOTS = 8;
export function chainSlot(chain: string, allChains: string[]): number {
  const i = [...allChains].sort().indexOf(chain);
  return i >= 0 && i < SERIES_SLOTS ? i + 1 : 0; // 0 = "other" (grey)
}
