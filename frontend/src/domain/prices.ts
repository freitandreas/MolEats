/**
 * Grocery prices: the group's shared price data (stores, products, prices per day) and what the app
 * reads from it – the product a receipt line is, what it cost last time at the same chain, which
 * prices changed, how expensive the chains are compared with each other, and what the shopping list
 * would cost where. Pure (tested in prices.test.ts).
 *
 * Prices are compared by their regular price: an offer is not a price change.
 */
import type { Row } from '../types';
import type { Aisle } from './aisles';
import { nameKey, stem, type ShopItem } from './kitchen';
import { normalize } from './places';

export const PRODUCT_UNITS = ['g', 'ml', 'piece'] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];
export type Per = 'kg' | 'l' | 'piece' | 'pack';

export interface Store extends Row {
  chain: string;
  branch?: string;
  address?: string;
  postcode?: string;
  city: string;
  country: string;
  currency: string;
}

export interface Product extends Row {
  name: { de?: string; en?: string };
  brand?: string;
  size?: number;
  unit?: ProductUnit;
  /** Sold by weight: price per kg, quantity in kg. */
  loose?: boolean;
  food?: string;
  aisle?: Aisle;
  /** Receipt texts it was seen as, per chain. */
  aliases?: { c: string; t: string }[];
}

export interface PriceRow extends Row {
  storeId: string;
  productId: string;
  /** Day of purchase, YYYY-MM-DD. */
  date: string;
  /** Per pack (per kg when sold by weight), what was paid. */
  price: number;
  qty: number;
  unitPrice: number;
  per: Per;
  /** The price before the offer, if it was on offer. */
  regular?: number;
  currency: string;
  source: 'receipt' | 'shelf';
}

/* ---------- names and keys (same rules as the server: slugify_, normName_) ---------- */

/** Chain key: "BILLA PLUS" and "Billa Plus" are the same chain. */
export function chainKey(chain: string): string {
  return (
    normalize(chain)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'item'
  );
}

/** A receipt text as stored in the aliases. */
export const normText = (s: string) =>
  normalize(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 60);

export const productName = (p: Pick<Product, 'name'>, lang: 'de' | 'en') => p.name[lang] || p.name[lang === 'de' ? 'en' : 'de'] || '';

/** Pack as text-ready parts: 250 g, 1.5 l, 10 pieces; null when sold by weight or unknown. */
export function packOf(p: Pick<Product, 'size' | 'unit' | 'loose'>): { amount: number; unit: 'g' | 'kg' | 'ml' | 'l' | 'piece' } | null {
  if (p.loose || !p.size || !p.unit) return null;
  if (p.unit === 'g' && p.size >= 1000) return { amount: p.size / 1000, unit: 'kg' };
  if (p.unit === 'ml' && p.size >= 1000) return { amount: p.size / 1000, unit: 'l' };
  return { amount: p.size, unit: p.unit };
}

const packKey = (p: Pick<Product, 'size' | 'unit' | 'loose'>) => (p.loose ? 'loose' : `${p.size ?? ''}${p.unit ?? ''}`);

/** Price per kg / l / piece (per pack if the size is unknown): the same as the server stores. */
export function unitPriceOf(p: Pick<Product, 'size' | 'unit' | 'loose'>, price: number): { unitPrice: number; per: Per } {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const size = p.size ?? 0;
  if (p.loose) return { unitPrice: r(price), per: 'kg' };
  if (size > 0 && p.unit === 'g') return { unitPrice: r((price / size) * 1000), per: 'kg' };
  if (size > 0 && p.unit === 'ml') return { unitPrice: r((price / size) * 1000), per: 'l' };
  if (size > 0 && p.unit === 'piece') return { unitPrice: r(price / size), per: 'piece' };
  return { unitPrice: r(price), per: 'pack' };
}

/** What a price normally is: the regular price of an offer, else the price paid. */
export const regularOf = (p: Pick<PriceRow, 'price' | 'regular'>) => p.regular ?? p.price;
/** Unit price at the regular price. */
export const regularUnit = (p: Pick<PriceRow, 'price' | 'regular' | 'unitPrice'>) => (p.regular ? (p.unitPrice * p.regular) / p.price : p.unitPrice);

/* ---------- matching a receipt to the known data ---------- */

export interface StoreDraft {
  chain: string;
  branch?: string;
  address?: string;
  postcode?: string;
  city?: string;
  country?: string;
}

/** The known store: same chain, branch (address, else branch name), city and country. */
export function findStore(s: StoreDraft, stores: Store[]): Store | undefined {
  const place = nameKey(s.address || s.branch || '');
  return stores.find(
    (r) =>
      !r.deleted &&
      chainKey(r.chain) === chainKey(s.chain) &&
      nameKey(r.city) === nameKey(s.city ?? '') &&
      (!s.country || r.country === s.country) &&
      nameKey(r.address || r.branch || '') === place,
  );
}

export interface ProductDraft {
  name: { de?: string; en?: string };
  brand?: string;
  size?: number;
  unit?: ProductUnit;
  loose?: boolean;
}

/**
 * The known product for a receipt line: one seen with the same receipt text at this chain, else one
 * with the same brand, pack and name (either language).
 */
export function findProduct(line: ProductDraft & { text?: string }, products: Product[], chain: string): { product: Product; by: 'text' | 'name' } | undefined {
  const text = line.text ? normText(line.text) : '';
  const live = products.filter((p) => !p.deleted);
  if (text) {
    const hit = live.find((p) => p.aliases?.some((a) => a.c === chain && a.t === text));
    if (hit) return { product: hit, by: 'text' };
  }
  const brand = nameKey(line.brand ?? '');
  const pack = packKey(line);
  const en = nameKey(line.name.en ?? '');
  const de = nameKey(line.name.de ?? '');
  const hit = live.find(
    (p) =>
      nameKey(p.brand ?? '') === brand &&
      packKey(p) === pack &&
      ((!!en && nameKey(p.name.en ?? '') === en) || (!!de && nameKey(p.name.de ?? '') === de)),
  );
  return hit ? { product: hit, by: 'name' } : undefined;
}

/** Products for a search text: all words found in the name (either language) or brand. */
export function searchProducts(query: string, products: Product[], limit = 30): Product[] {
  const q = nameKey(query).split(' ').filter(Boolean).map(stem);
  if (!q.length) return [];
  const out: { p: Product; score: number }[] = [];
  for (const p of products) {
    if (p.deleted) continue;
    const words = nameKey([p.name.de, p.name.en, p.brand].filter(Boolean).join(' '))
      .split(' ')
      .map(stem);
    if (!q.every((w) => words.some((x) => x.startsWith(w) || (w.length >= 4 && x.endsWith(w))))) continue;
    out.push({ p, score: words.length });
  }
  return out
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((x) => x.p);
}

/* ---------- history ---------- */

const byTime = (a: PriceRow, b: PriceRow) => a.date.localeCompare(b.date) || (a.rev ?? 0) - (b.rev ?? 0) || a.id.localeCompare(b.id);

/** The last price of a product at a chain before (or on) a day, not counting the given rows (e.g. this receipt's). */
export function previousAt(
  prices: PriceRow[],
  storeById: Map<string, Store>,
  productId: string,
  chain: string,
  date: string,
  exclude: Set<string> = new Set(),
): PriceRow | undefined {
  let best: PriceRow | undefined;
  for (const p of prices) {
    if (p.deleted || p.productId !== productId || p.date > date || exclude.has(p.id)) continue;
    const s = storeById.get(p.storeId);
    if (!s || chainKey(s.chain) !== chain) continue;
    if (!best || byTime(best, p) < 0) best = p;
  }
  return best;
}

/** Relative change of the regular price, e.g. 0.12 for +12 %. */
export function changeOf(before: Pick<PriceRow, 'price' | 'regular'>, now: Pick<PriceRow, 'price' | 'regular'>): number {
  const a = regularOf(before);
  return a > 0 ? (regularOf(now) - a) / a : 0;
}

export interface PriceChange {
  productId: string;
  chain: string;
  from: PriceRow;
  to: PriceRow;
  change: number;
}

/**
 * The latest change of the regular price per product and chain, for changes on or after `since`
 * (YYYY-MM-DD); changes under 1 % are left out. Newest first.
 */
export function priceChanges(prices: PriceRow[], storeById: Map<string, Store>, since: string): PriceChange[] {
  const series = new Map<string, PriceRow[]>();
  for (const p of prices) {
    if (p.deleted) continue;
    const s = storeById.get(p.storeId);
    if (!s) continue;
    const key = `${p.productId}|${chainKey(s.chain)}`;
    const list = series.get(key);
    if (list) list.push(p);
    else series.set(key, [p]);
  }
  const out: PriceChange[] = [];
  for (const [key, list] of series) {
    if (list.length < 2) continue;
    list.sort(byTime);
    for (let i = list.length - 1; i > 0; i--) {
      const change = changeOf(list[i - 1], list[i]);
      if (Math.abs(change) < 0.01) continue;
      if (list[i].date >= since) {
        const [productId, chain] = key.split('|');
        out.push({ productId, chain, from: list[i - 1], to: list[i], change });
      }
      break; // only the latest change counts
    }
  }
  return out.sort((a, b) => b.to.date.localeCompare(a.to.date) || Math.abs(b.change) - Math.abs(a.change));
}

/** Latest price of a product at each chain (since a day), cheapest regular unit price first. */
export function latestByChain(prices: PriceRow[], storeById: Map<string, Store>, productId: string, since = ''): { chain: string; row: PriceRow; store: Store }[] {
  const best = new Map<string, { row: PriceRow; store: Store }>();
  for (const p of prices) {
    if (p.deleted || p.productId !== productId || p.date < since) continue;
    const store = storeById.get(p.storeId);
    if (!store) continue;
    const key = chainKey(store.chain);
    const cur = best.get(key);
    if (!cur || byTime(cur.row, p) < 0) best.set(key, { row: p, store });
  }
  return [...best.entries()].map(([chain, v]) => ({ chain, ...v })).sort((a, b) => regularUnit(a.row) - regularUnit(b.row));
}

/** The name a chain is written as most often. */
export function chainNames(stores: Store[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const s of stores) {
    if (s.deleted) continue;
    const k = chainKey(s.chain);
    const m = counts.get(k) ?? new Map<string, number>();
    m.set(s.chain, (m.get(s.chain) ?? 0) + 1);
    counts.set(k, m);
  }
  return new Map([...counts].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
}

/* ---------- comparing chains ---------- */

export interface Region {
  country?: string;
  city?: string;
}

const inRegion = (s: Store, r: Region) => (!r.country || s.country === r.country) && (!r.city || nameKey(s.city) === nameKey(r.city));

export interface ChainIndex {
  chain: string;
  /** 100 = the average of the chains for the same things; 90 = 10 % cheaper. */
  index: number;
  /** Products (or foods) it is based on. */
  n: number;
}

/**
 * How expensive each chain is compared with the others: for every product – or, across brands, every
 * food – with regular prices at two or more chains (since a day, in one currency and region), each
 * chain's cheapest unit price against the average; the geometric mean of those ratios × 100.
 */
export function chainIndex(
  prices: PriceRow[],
  productById: Map<string, Product>,
  storeById: Map<string, Store>,
  o: { since: string; currency: string; region?: Region },
): ChainIndex[] {
  // latest regular unit price per (product, chain)
  const latest = new Map<string, { row: PriceRow; chain: string; product: Product }>();
  for (const p of prices) {
    if (p.deleted || p.date < o.since || p.currency !== o.currency) continue;
    const store = storeById.get(p.storeId);
    const product = productById.get(p.productId);
    if (!store || !product || (o.region && !inRegion(store, o.region))) continue;
    const chain = chainKey(store.chain);
    const key = `${p.productId}|${chain}`;
    const cur = latest.get(key);
    if (!cur || byTime(cur.row, p) < 0) latest.set(key, { row: p, chain, product });
  }
  // cheapest per comparable thing (the food, across brands; else the product) and chain
  const things = new Map<string, Map<string, number>>();
  for (const { row, chain, product } of latest.values()) {
    const thing = product.food ? `f:${product.food}:${row.per}` : `p:${product.id}`;
    const m = things.get(thing) ?? new Map<string, number>();
    const u = regularUnit(row);
    if (!m.has(chain) || u < m.get(chain)!) m.set(chain, u);
    things.set(thing, m);
  }
  const logs = new Map<string, number[]>();
  for (const m of things.values()) {
    if (m.size < 2) continue;
    const mean = [...m.values()].reduce((a, b) => a + b, 0) / m.size;
    if (!(mean > 0)) continue;
    for (const [chain, u] of m) {
      const list = logs.get(chain) ?? [];
      list.push(Math.log(u / mean));
      logs.set(chain, list);
    }
  }
  return [...logs]
    .map(([chain, l]) => ({ chain, index: Math.round(100 * Math.exp(l.reduce((a, b) => a + b, 0) / l.length)), n: l.length }))
    .sort((a, b) => a.index - b.index || b.n - a.n);
}

/* ---------- price trends ---------- */

export interface TrendPoint {
  /** YYYY-MM */
  month: string;
  /** 100 = the first month; 104 = 4 % dearer since then. */
  index: number;
  /** Prices compared that month (0: no new prices, the index holds). */
  n: number;
}

/** The last `count` months up to (and with) the month of `day`: ["2026-01", …, "2026-12"]. */
export function monthsUpTo(day: string, count: number): string[] {
  const [y, m] = day.split('-').map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/**
 * How the prices of the same things changed, month by month, per group (all, a chain or a store):
 * each regular price seen in a month is compared with the last known one of the same product at the
 * same chain (or store) – at most a year older – and a month's change is the geometric mean of those
 * ratios (a chained Jevons index). Offers don't count, and neither do products seen only once.
 * Groups start at 100 in their first month with a price.
 */
export function priceTrends(
  prices: PriceRow[],
  storeById: Map<string, Store>,
  o: { currency: string; months: string[]; region?: Region; groupOf: (store: Store) => string | null; byStore?: boolean },
): Map<string, TrendPoint[]> {
  const first = o.months[0];
  const end = o.months[o.months.length - 1];
  // the year before the first month gives the starting prices
  const from = `${String(Number(first.slice(0, 4)) - 1)}${first.slice(4)}`;
  const rows = prices
    .filter((p) => !p.deleted && p.currency === o.currency && p.date.slice(0, 7) >= from && p.date.slice(0, 7) <= end)
    .sort(byTime);
  const groups = new Map<string, { last: Map<string, { u: number; date: string }>; logs: Map<string, number[]>; seen: Set<string> }>();
  for (const p of rows) {
    const store = storeById.get(p.storeId);
    if (!store || (o.region && !inRegion(store, o.region))) continue;
    const g = o.groupOf(store);
    if (!g) continue;
    const group = groups.get(g) ?? { last: new Map(), logs: new Map(), seen: new Set<string>() };
    groups.set(g, group);
    const pair = `${p.productId}|${o.byStore ? store.id : chainKey(store.chain)}`;
    const u = regularUnit(p);
    const month = p.date.slice(0, 7);
    const before = group.last.get(pair);
    if (month >= first) {
      group.seen.add(month);
      if (before && before.date.slice(0, 7) < month && Date.parse(p.date) - Date.parse(before.date) <= 366 * 864e5 && u > 0 && before.u > 0) {
        const list = group.logs.get(month) ?? [];
        list.push(Math.log(u / before.u));
        group.logs.set(month, list);
      }
    }
    // the month's last price is what the next month compares with (several in one month: the latest)
    group.last.set(pair, { u, date: p.date });
  }
  const out = new Map<string, TrendPoint[]>();
  for (const [g, group] of groups) {
    const start = o.months.findIndex((m) => group.seen.has(m) || group.logs.has(m));
    if (start < 0) continue;
    let index = 100;
    const points: TrendPoint[] = [];
    for (const month of o.months.slice(start)) {
      const logs = group.logs.get(month) ?? [];
      if (logs.length && points.length) index *= Math.exp(logs.reduce((a, b) => a + b, 0) / logs.length);
      points.push({ month, index, n: points.length ? logs.length : 0 });
    }
    out.set(g, points);
  }
  return out;
}

/** Change of a trend from its first to its last point (0.04 = 4 % dearer), or null without comparisons. */
export function trendChange(points: TrendPoint[] | undefined): number | null {
  if (!points || points.length < 2 || !points.some((p) => p.n > 0)) return null;
  return points[points.length - 1].index / points[0].index - 1;
}

/**
 * Change of one product's regular price since a day, per chain where it was seen before and after,
 * averaged (geometric) over the chains: {change, from} or null.
 */
export function productTrend(prices: PriceRow[], storeById: Map<string, Store>, productId: string, since: string): { change: number; from: string } | null {
  const byChain = new Map<string, PriceRow[]>();
  for (const p of prices) {
    if (p.deleted || p.productId !== productId) continue;
    const s = storeById.get(p.storeId);
    if (!s) continue;
    const k = `${chainKey(s.chain)}|${p.currency}`;
    byChain.set(k, [...(byChain.get(k) ?? []), p]);
  }
  const logs: number[] = [];
  let from = '';
  for (const rows of byChain.values()) {
    rows.sort(byTime);
    const start = [...rows].reverse().find((r) => r.date <= since) ?? rows.find((r) => r.date >= since);
    const last = rows[rows.length - 1];
    if (!start || start === last || last.date <= start.date) continue;
    const a = regularUnit(start);
    const b = regularUnit(last);
    if (a > 0 && b > 0) {
      logs.push(Math.log(b / a));
      if (!from || start.date < from) from = start.date;
    }
  }
  return logs.length ? { change: Math.exp(logs.reduce((x, y) => x + y, 0) / logs.length) - 1, from } : null;
}

/* ---------- what the shopping list costs where ---------- */

/** Piece weight of a food in grams (from the nutrition catalog), for "2 onions" vs onions by the kg. */
export type PieceGrams = (food: string) => number | undefined;

interface Need {
  g?: number;
  ml?: number;
  piece?: number;
}

function needOf(item: Pick<ShopItem, 'amount' | 'unit'>): Need | null {
  const a = item.amount;
  if (!a) return null;
  switch (item.unit) {
    case 'g':
      return { g: a };
    case 'kg':
      return { g: a * 1000 };
    case 'ml':
      return { ml: a };
    case 'l':
      return { ml: a * 1000 };
    case undefined:
    case 'piece':
      return { piece: a };
    default:
      return null;
  }
}

/** What buying enough of a product costs (whole packs; by weight exactly), or null if it can't be told. */
export function costFor(item: Pick<ShopItem, 'amount' | 'unit' | 'food'>, product: Product, row: PriceRow, pieceGrams: PieceGrams): number | null {
  const need = needOf(item);
  const price = regularOf(row);
  const w = item.food ? pieceGrams(item.food) : undefined;
  if (product.loose) {
    const g = need?.g ?? (need?.piece && w ? need.piece * w : undefined) ?? w;
    return g ? (price * g) / 1000 : null;
  }
  if (!need || !product.size || !product.unit) return price; // one pack
  let n: number | undefined;
  if (product.unit === 'g') n = need.g ?? (need.piece && w ? need.piece * w : undefined);
  else if (product.unit === 'ml') n = need.ml;
  else n = need.piece ?? (need.g && w ? need.g / w : undefined);
  if (n === undefined) return price;
  return Math.max(1, Math.ceil(n / product.size - 1e-9)) * price;
}

/** Products that are this shopping item: the same food, else the item's name in the product's name. */
export function productsFor(item: Pick<ShopItem, 'name' | 'food'>, products: Product[]): Product[] {
  const words = nameKey(item.name).split(' ').filter(Boolean).map(stem);
  return products.filter((p) => {
    if (p.deleted) return false;
    if (item.food && p.food) return p.food === item.food;
    if (!words.length) return false;
    const names = [p.name.de, p.name.en].filter(Boolean).map((n) => nameKey(n!).split(' ').map(stem));
    return names.some((n) => words.every((w) => n.includes(w) || n.some((x) => w.length >= 4 && x.endsWith(w))));
  });
}

export interface ItemOffer {
  chain: string;
  cost: number;
  product: Product;
  row: PriceRow;
}

export interface ListEstimate {
  /**
   * The chains with the most items priced (at least half as many as the best one), cheapest first: `n` items
   * with a price costing `total`; `same` = what the items every listed chain has cost there.
   */
  chains: { chain: string; n: number; total: number; same: number }[];
  /** How many items every listed chain has a price for. */
  sameN: number;
  /** Per shopping item: the cheapest offer per chain, cheapest first. */
  items: Map<string, ItemOffer[]>;
}

/** What the open shopping items cost at each chain, by the latest regular prices (since a day, one currency, a region). */
export function estimateList(
  items: ShopItem[],
  products: Product[],
  prices: PriceRow[],
  storeById: Map<string, Store>,
  o: { since: string; currency: string; region?: Region; pieceGrams: PieceGrams; maxChains?: number },
): ListEstimate {
  const productById = new Map(products.map((p) => [p.id, p]));
  // latest row per (product, chain)
  const latest = new Map<string, Map<string, PriceRow>>();
  for (const p of prices) {
    if (p.deleted || p.date < o.since || p.currency !== o.currency || !productById.has(p.productId)) continue;
    const store = storeById.get(p.storeId);
    if (!store || (o.region && !inRegion(store, o.region))) continue;
    const chain = chainKey(store.chain);
    const m = latest.get(p.productId) ?? new Map<string, PriceRow>();
    const cur = m.get(chain);
    if (!cur || byTime(cur, p) < 0) m.set(chain, p);
    latest.set(p.productId, m);
  }
  const perItem = new Map<string, ItemOffer[]>();
  for (const item of items) {
    const best = new Map<string, ItemOffer>();
    for (const product of productsFor(item, products)) {
      for (const [chain, row] of latest.get(product.id) ?? []) {
        const cost = costFor(item, product, row, o.pieceGrams);
        if (cost === null) continue;
        const cur = best.get(chain);
        if (!cur || cost < cur.cost) best.set(chain, { chain, cost, product, row });
      }
    }
    if (best.size) perItem.set(item.id, [...best.values()].sort((a, b) => a.cost - b.cost));
  }
  const totals = new Map<string, { n: number; total: number }>();
  for (const offers of perItem.values()) {
    for (const of of offers) {
      const t = totals.get(of.chain) ?? { n: 0, total: 0 };
      t.n++;
      t.total += of.cost;
      totals.set(of.chain, t);
    }
  }
  // the chains with the most of the items (at least half as many as the best one), so the
  // comparison covers as much of the list as it can
  const most = Math.max(0, ...[...totals.values()].map((t) => t.n));
  const chosen = [...totals]
    .filter(([, t]) => t.n * 2 >= most)
    .sort((a, b) => b[1].n - a[1].n || a[1].total - b[1].total)
    .slice(0, o.maxChains ?? 4)
    .map(([chain]) => chain);
  const sameItems = [...perItem.values()].filter((offers) => chosen.every((c) => offers.some((x) => x.chain === c)));
  const chains = chosen
    .map((chain) => ({
      chain,
      n: totals.get(chain)!.n,
      total: round2(totals.get(chain)!.total),
      same: round2(sameItems.reduce((sum, offers) => sum + offers.find((x) => x.chain === chain)!.cost, 0)),
    }))
    .sort((a, b) => a.same - b.same || b.n - a.n);
  return { chains, sameN: sameItems.length, items: perItem };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
