import { describe, expect, it } from 'vitest';
import { cleanKitchen, type ShopItem } from './domain/kitchen';
import {
  chainIndex,
  chainKey,
  changeOf,
  costFor,
  estimateList,
  findProduct,
  findStore,
  latestByChain,
  previousAt,
  priceChanges,
  searchProducts,
  unitPriceOf,
  type PriceRow,
  type Product,
  type Store,
} from './domain/prices';
import { parseNumber, parseReceiptAnswer, receiptSum } from './domain/receiptImport';

const TODAY = '2026-12-21';

/* ---------- reading an assistant's answer ---------- */

describe('receipt import', () => {
  const block = {
    format: 'moleats.receipt.v1',
    status: 'ok',
    store: { chain: 'BILLA', address: 'Neubaugasse 1', postcode: '1070', city: 'Wien', country: 'at' },
    date: '18.12.2026',
    currency: 'eur',
    total: '6,68',
    items: [
      { text: 'BILLA Bio Haferdrink', name: { de: 'Haferdrink', en: 'Oat drink' }, brand: 'BILLA Bio', size: 1, unit: 'l', qty: 2, price: '1,49', generic: 'Oat milk', aisle: 'drinks' },
      { text: 'Bananen', name: { de: 'Bananen', en: 'Bananas' }, loose: true, weight: '0,834', price: '1,99', aisle: 'fruit' },
      { text: 'Tofu natur', name: { de: 'Tofu natur' }, brand: 'Ja! Natürlich', size: 200, unit: 'g', price: 2.29, regular: 2.79, aisle: 'nonsense' },
      { text: 'Pfand', kind: 'deposit', lineTotal: 0.25 },
      { text: 'Rabatt Aktion', kind: 'discount', lineTotal: -0.5 },
      { text: '???', name: { de: 'Unlesbar' } },
    ],
  };
  const answer = `Here is the receipt:\n\n\`\`\`json\n${JSON.stringify(block, null, 2)}\n\`\`\`\nAnything else?`;

  it('reads store, day, currency, lines and what is not a price', () => {
    const r = parseReceiptAnswer(answer, TODAY);
    expect(r.problem).toBeUndefined();
    expect(r.store).toEqual({ chain: 'BILLA', address: 'Neubaugasse 1', postcode: '1070', city: 'Wien', country: 'AT' });
    expect(r.date).toBe('2026-12-18');
    expect(r.currency).toBe('EUR');
    expect(r.total).toBe(6.68);
    expect(r.lines).toHaveLength(3);
    expect(r.lines[0]).toEqual({
      text: 'BILLA Bio Haferdrink',
      name: { de: 'Haferdrink', en: 'Oat drink' },
      brand: 'BILLA Bio',
      size: 1000,
      unit: 'ml',
      qty: 2,
      price: 1.49,
      generic: 'Oat milk',
      aisle: 'drinks',
    });
    expect(r.lines[1]).toMatchObject({ loose: true, qty: 0.834, price: 1.99 });
    expect(r.lines[1].size).toBeUndefined();
    expect(r.lines[2]).toMatchObject({ price: 2.29, regular: 2.79, size: 200, unit: 'g' });
    expect(r.lines[2].aisle).toBeUndefined();
    expect(r.skipped).toEqual([
      { text: 'Pfand', kind: 'deposit', amount: 0.25 },
      { text: 'Rabatt Aktion', kind: 'discount', amount: -0.5 },
    ]);
    expect(r.notices).toContainEqual({ code: 'no_price', n: 1 });
    expect(r.notices.some((n) => n.code === 'total_mismatch')).toBe(false);
    expect(receiptSum(r.lines)).toBe(6.93);
  });

  it('tells when the total does not add up, and leaves out a day in the future', () => {
    const r = parseReceiptAnswer(JSON.stringify({ ...block, total: 20, date: '2027-01-05' }), TODAY);
    expect(r.notices).toContainEqual({ code: 'total_mismatch', sum: 6.68, total: 20 });
    expect(r.date).toBeUndefined();
    expect(r.notices).toContainEqual({ code: 'no_date' });
  });

  it('recognises other answers', () => {
    expect(parseReceiptAnswer('Sorry, I cannot see an image.', TODAY).problem).toBe('no_data');
    expect(parseReceiptAnswer('{"format":"moleats.recipe.v1","title":"x"}', TODAY)).toMatchObject({ problem: 'wrong_type', otherType: 'recipe' });
    expect(parseReceiptAnswer('{"format":"moleats.receipt.v1","status":"not_a_receipt"}', TODAY).problem).toBe('not_a_receipt');
    expect(parseReceiptAnswer('{"format":"moleats.receipt.v1","status":"unreadable"}', TODAY).problem).toBe('unreadable');
  });

  it('reads numbers with a decimal comma or a currency sign', () => {
    expect(parseNumber('2,29')).toBe(2.29);
    expect(parseNumber('€ 1.234,56')).toBe(1234.56);
    expect(parseNumber('1,234.56')).toBe(1234.56);
    expect(parseNumber('0.834 kg')).toBe(0.834);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber(Infinity)).toBeNull();
  });
});

/* ---------- the shared price data ---------- */

const store = (id: string, chain: string, city: string, address = ''): Store => ({ id, rev: 1, chain, city, country: 'AT', currency: 'EUR', ...(address ? { address } : {}) });
const stores = [store('st1', 'BILLA', 'Wien', 'Neubaugasse 1'), store('st2', 'Billa', 'Wien', 'Mariahilfer Str. 10'), store('st3', 'HOFER', 'Wien'), store('st4', 'SPAR', 'Graz')];
const storeById = new Map(stores.map((s) => [s.id, s]));

const products: Product[] = [
  { id: 'p1', rev: 1, name: { de: 'Haferdrink', en: 'Oat drink' }, brand: 'BILLA Bio', size: 1000, unit: 'ml', food: 'uOat', aliases: [{ c: 'billa', t: 'billa bio haferdrink' }] },
  { id: 'p2', rev: 1, name: { de: 'Haferdrink', en: 'Oat drink' }, brand: 'Natur aktiv', size: 1000, unit: 'ml', food: 'uOat' },
  { id: 'p3', rev: 1, name: { de: 'Bananen', en: 'Bananas' }, loose: true, food: 'uBan' },
  { id: 'p4', rev: 1, name: { de: 'Tofu natur', en: 'Tofu' }, brand: 'Ja! Natürlich', size: 200, unit: 'g', food: 'uTofu' },
  { id: 'p5', rev: 1, name: { de: 'Eier', en: 'Eggs' }, size: 10, unit: 'piece', food: 'uEgg' },
];
const productById = new Map(products.map((p) => [p.id, p]));

let rev = 0;
function row(id: string, storeId: string, productId: string, date: string, price: number, regular?: number): PriceRow {
  const p = productById.get(productId)!;
  return { id, rev: ++rev, storeId, productId, date, price, qty: 1, ...unitPriceOf(p, price), ...(regular ? { regular } : {}), currency: 'EUR', source: 'receipt' };
}
const prices: PriceRow[] = [
  row('q1', 'st1', 'p1', '2026-10-01', 1.39),
  row('q2', 'st2', 'p1', '2026-11-15', 1.49),
  row('q3', 'st1', 'p1', '2026-12-10', 1.19, 1.49), // on offer: not a change
  row('q4', 'st3', 'p2', '2026-12-01', 0.99),
  row('q5', 'st1', 'p3', '2026-12-10', 1.99),
  row('q6', 'st3', 'p3', '2026-12-01', 1.79),
  row('q7', 'st1', 'p4', '2026-12-10', 2.29),
  row('q8', 'st3', 'p4', '2026-12-01', 1.99),
  row('q9', 'st4', 'p4', '2026-12-05', 2.49),
  row('q10', 'st3', 'p2', '2026-09-01', 0.89),
  { ...row('q11', 'st3', 'p4', '2026-12-15', 0.5), deleted: true },
];

describe('stores and products', () => {
  it('a chain is the same however it is written', () => {
    expect(chainKey('BILLA PLUS')).toBe('billa-plus');
    expect(chainKey(' Billa  Plus ')).toBe('billa-plus');
    expect(chainKey('Hofer KG')).not.toBe(chainKey('Hofer'));
  });

  it('prices per kg, litre, piece or pack', () => {
    expect(unitPriceOf({ size: 1000, unit: 'ml' }, 1.49)).toEqual({ unitPrice: 1.49, per: 'l' });
    expect(unitPriceOf({ size: 200, unit: 'g' }, 2.29)).toEqual({ unitPrice: 11.45, per: 'kg' });
    expect(unitPriceOf({ loose: true }, 1.99)).toEqual({ unitPrice: 1.99, per: 'kg' });
    expect(unitPriceOf({ size: 10, unit: 'piece' }, 3.49)).toEqual({ unitPrice: 0.349, per: 'piece' });
    expect(unitPriceOf({}, 2)).toEqual({ unitPrice: 2, per: 'pack' });
  });

  it('finds the known store by chain, place and city', () => {
    expect(findStore({ chain: 'Billa', address: 'neubaugasse 1', city: 'wien', country: 'AT' }, stores)?.id).toBe('st1');
    expect(findStore({ chain: 'BILLA', address: 'Neubaugasse 2', city: 'Wien' }, stores)).toBeUndefined();
    expect(findStore({ chain: 'HOFER', city: 'Wien' }, stores)?.id).toBe('st3');
    expect(findStore({ chain: 'HOFER', city: 'Graz' }, stores)).toBeUndefined();
  });

  it('finds the product by its receipt text at the chain, else by brand, pack and name', () => {
    const line = { text: 'BILLA  Bio Haferdrink', name: { de: 'Hafer Drink' }, brand: 'BILLA Bio', size: 1000, unit: 'ml' as const };
    expect(findProduct(line, products, 'billa')).toEqual({ product: products[0], by: 'text' });
    expect(findProduct(line, products, 'hofer')).toBeUndefined(); // other chain, other name
    expect(findProduct({ ...line, name: { en: 'oat drink' } }, products, 'hofer')).toEqual({ product: products[0], by: 'name' });
    expect(findProduct({ ...line, name: { en: 'Oat drink' }, size: 500 }, products, 'hofer')).toBeUndefined();
  });

  it('searches names in both languages and brands', () => {
    expect(searchProducts('hafer', products).map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(searchProducts('natur aktiv', products).map((p) => p.id)).toEqual(['p2']);
    expect(searchProducts('banana', products).map((p) => p.id)).toEqual(['p3']);
    expect(searchProducts(' ', products)).toEqual([]);
  });
});

describe('price changes', () => {
  it('compares regular prices: an offer is not a change', () => {
    expect(changeOf({ price: 1.39 }, { price: 1.49 })).toBeCloseTo(0.0719, 3);
    expect(changeOf({ price: 1.49 }, { price: 1.19, regular: 1.49 })).toBe(0);
  });

  it('the last price at the same chain, without this receipt', () => {
    expect(previousAt(prices, storeById, 'p1', 'billa', '2026-12-10', new Set(['q3']))?.id).toBe('q2');
    expect(previousAt(prices, storeById, 'p1', 'billa', '2026-11-01')?.id).toBe('q1');
    expect(previousAt(prices, storeById, 'p1', 'hofer', '2026-12-31')).toBeUndefined();
  });

  it('lists the latest change per product and chain since a day', () => {
    const c = priceChanges(prices, storeById, '2026-10-01');
    expect(c.map((x) => [x.productId, x.chain, x.from.id, x.to.id])).toEqual([
      ['p2', 'hofer', 'q10', 'q4'],
      ['p1', 'billa', 'q1', 'q2'],
    ]);
    expect(c[0].change).toBeCloseTo(0.1124, 3);
    expect(priceChanges(prices, storeById, '2026-12-01').map((x) => x.productId)).toEqual(['p2']);
  });

  it('latest price per chain, cheapest first, without deleted rows', () => {
    const l = latestByChain(prices, storeById, 'p4');
    expect(l.map((x) => [x.chain, x.row.id])).toEqual([
      ['hofer', 'q8'],
      ['billa', 'q7'],
      ['spar', 'q9'],
    ]);
  });
});

describe('markets compared', () => {
  it('ranks chains by the same things, across brands of a food', () => {
    const idx = chainIndex(prices, productById, storeById, { since: '2026-09-01', currency: 'EUR' });
    expect(idx.map((i) => i.chain)).toEqual(['hofer', 'billa', 'spar']);
    expect(idx[0].index).toBeLessThan(100);
    expect(idx[1].index).toBeGreaterThan(100);
    expect(idx.find((i) => i.chain === 'billa')?.n).toBe(3); // oat drink (2 brands), bananas, tofu
    expect(idx.find((i) => i.chain === 'spar')?.n).toBe(1);
  });

  it('within a region or currency only', () => {
    expect(chainIndex(prices, productById, storeById, { since: '2026-09-01', currency: 'EUR', region: { city: 'Graz' } })).toEqual([]);
    expect(chainIndex(prices, productById, storeById, { since: '2026-09-01', currency: 'CHF' })).toEqual([]);
    expect(chainIndex(prices, productById, storeById, { since: '2026-09-01', currency: 'EUR', region: { city: 'wien' } }).map((i) => i.chain)).toEqual(['hofer', 'billa']);
  });
});

describe('what the shopping list costs where', () => {
  const pieceGrams = (food: string) => ({ uBan: 120, uEgg: 60 })[food];
  const shop = (id: string, name: string, extra: Partial<ShopItem> = {}): ShopItem => ({ id, at: 1, name, ...extra });

  it('buys whole packs, loose goods by weight, pieces by the piece weight', () => {
    const p4 = productById.get('p4')!;
    const p3 = productById.get('p3')!;
    const p5 = productById.get('p5')!;
    expect(costFor({ amount: 400, unit: 'g', food: 'uTofu' }, p4, row('x', 'st1', 'p4', TODAY, 2.29), pieceGrams)).toBeCloseTo(4.58);
    expect(costFor({ amount: 3, food: 'uBan' }, p3, row('x', 'st1', 'p3', TODAY, 2), pieceGrams)).toBeCloseTo(0.72);
    expect(costFor({ amount: 12, food: 'uEgg' }, p5, row('x', 'st1', 'p5', TODAY, 3.49), pieceGrams)).toBeCloseTo(6.98);
    expect(costFor({ amount: 1, unit: 'tbsp' }, p4, row('x', 'st1', 'p4', TODAY, 2.29), pieceGrams)).toBe(2.29); // can't tell: one pack
    expect(costFor({}, p3, row('x', 'st1', 'p3', TODAY, 2), () => undefined)).toBeNull();
  });

  it('compares the chains by the items they all have', () => {
    const items = [
      shop('i1', 'Hafermilch', { food: 'uOat', amount: 2, unit: 'l' }),
      shop('i2', 'Bananen', { food: 'uBan', amount: 3 }),
      shop('i3', 'Tofu', { food: 'uTofu', amount: 400, unit: 'g' }),
      shop('i4', 'Safran'),
    ];
    const e = estimateList(items, products, prices, storeById, { since: '2026-09-01', currency: 'EUR', pieceGrams });
    // spar has only the tofu: left out, so the comparison covers all three items
    expect(e.chains.map((c) => [c.chain, c.n, c.total, c.same])).toEqual([
      ['hofer', 3, 6.6, 6.6],
      ['billa', 3, 8.28, 8.28],
    ]);
    expect(e.sameN).toBe(3);
    expect(e.items.get('i1')?.[0]).toMatchObject({ chain: 'hofer', cost: 1.98 });
    expect(e.items.get('i3')?.map((x) => x.chain)).toEqual(['hofer', 'billa', 'spar']);
    expect(e.items.has('i4')).toBe(false);
    const one = estimateList(items, products, prices, storeById, { since: '2026-09-01', currency: 'EUR', pieceGrams, maxChains: 1 });
    expect(one.chains.map((c) => c.chain)).toEqual(['hofer']);
  });
});

describe('receipts on the device', () => {
  it('keeps only well-formed receipts', () => {
    const c = cleanKitchen({
      receipts: {
        '0123456789abcdef': { at: 1, date: '2026-12-18', store: 'st0123456789abcdef', n: 3, total: 6.68, currency: 'EUR', shelf: 'yes' },
        '0123456789abcde0': { at: 1, date: '2026-12-18', store: 'st1', n: 3 },
        '0123456789abcde1': { at: 1, date: '2026-12-18', store: 'st0123456789abcdef', n: 0 },
        'not-an-id': { at: 1, date: '2026-12-18', store: 'st0123456789abcdef', n: 1 },
      },
    });
    expect(Object.keys(c.receipts)).toEqual(['0123456789abcdef']);
    expect(c.receipts['0123456789abcdef']).toEqual({ id: '0123456789abcdef', at: 1, date: '2026-12-18', store: 'st0123456789abcdef', n: 3, total: 6.68, currency: 'EUR' });
  });
});

describe('price trends', async () => {
  const { monthsUpTo, priceTrends, productTrend, trendChange } = await import('./domain/prices');
  const hist: PriceRow[] = [
    row('t1', 'st1', 'p4', '2026-09-03', 2.0),
    row('t2', 'st3', 'p4', '2026-09-04', 1.8),
    row('t3', 'st1', 'p5', '2026-09-03', 3.0),
    row('t4', 'st1', 'p4', '2026-10-02', 2.2), // +10 %
    row('t5', 'st1', 'p5', '2026-10-02', 3.0), // ±0
    row('t6', 'st1', 'p4', '2026-11-20', 1.5, 2.2), // offer: regular unchanged
    row('t7', 'st3', 'p4', '2026-12-01', 1.98), // +10 % after three months
    row('t8', 'st4', 'p4', '2026-12-05', 2.49), // SPAR: first price, nothing to compare
  ];
  const months = monthsUpTo('2026-12-21', 4);
  it('counts months back', () => {
    expect(months).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    expect(monthsUpTo('2027-01-02', 3)).toEqual(['2026-11', '2026-12', '2027-01']);
  });
  const all = priceTrends(hist, storeById, { currency: 'EUR', months, groupOf: () => 'all' }).get('all')!;
  it('chains the monthly changes of the same products (offers left out)', () => {
    expect(all.map((p) => p.month)).toEqual(months);
    expect(all[0]).toEqual({ month: '2026-09', index: 100, n: 0 });
    // October: geometric mean of +10 % and ±0
    expect(all[1].index).toBeCloseTo(100 * Math.sqrt(1.1), 6);
    expect(all[1].n).toBe(2);
    // November: only an offer, compared at its regular price → no change
    expect(all[2].index).toBeCloseTo(all[1].index, 6);
    // December: HOFER tofu +10 % since September
    expect(all[3].index).toBeCloseTo(all[2].index * 1.1, 6);
    expect(trendChange(all)).toBeCloseTo(Math.sqrt(1.1) * 1.1 - 1, 6);
  });
  it('per chain, and only from a chain’s first month', () => {
    const by = priceTrends(hist, storeById, { currency: 'EUR', months, groupOf: (s) => chainKey(s.chain) });
    expect(by.get('billa')!.map((p) => Math.round(p.index * 10) / 10)).toEqual([100, 104.9, 104.9, 104.9]);
    expect(by.get('hofer')!.map((p) => Math.round(p.index))).toEqual([100, 100, 100, 110]);
    expect(by.get('spar')!.map((p) => p.month)).toEqual(['2026-12']);
    expect(trendChange(by.get('spar'))).toBeNull();
  });
  it('filters by region and currency', () => {
    const graz = priceTrends(hist, storeById, { currency: 'EUR', months, region: { country: 'AT', city: 'Graz' }, groupOf: () => 'all' });
    expect(graz.get('all')!.every((p) => p.index === 100)).toBe(true);
    expect(priceTrends(hist, storeById, { currency: 'CHF', months, groupOf: () => 'all' }).size).toBe(0);
  });
  it('a product’s change since a day', () => {
    const t = productTrend(hist, storeById, 'p4', '2026-09-01')!;
    // BILLA 2.0 → 2.2 (regular), HOFER 1.8 → 1.98: both +10 %
    expect(t.change).toBeCloseTo(0.1, 6);
    expect(t.from).toBe('2026-09-03');
    expect(productTrend(hist, storeById, 'p1', '2026-09-01')).toBeNull();
  });
});
