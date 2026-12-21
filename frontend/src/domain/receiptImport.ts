/**
 * Reads a receipt from an AI assistant's answer (format moleats.receipt.v1, see ui/prices/receiptPrompt.ts).
 * Everything is checked and cleaned; the member reviews the result before anything is saved.
 * Pure (tested in prices.test.ts).
 */
import { isAisle, type Aisle } from './aisles';
import { scanBalanced, tryParse } from './menuImport';
import type { ProductUnit, StoreDraft } from './prices';

export const RECEIPT_FORMAT = 'moleats.receipt.v1';
export const MAX_RECEIPT_LINES = 100;

export interface ReceiptLine {
  /** As printed on the receipt. */
  text?: string;
  name: { de?: string; en?: string };
  brand?: string;
  size?: number;
  unit?: ProductUnit;
  loose?: boolean;
  /** Packs, or kg when sold by weight. */
  qty: number;
  /** Per pack (per kg when sold by weight), after discounts. */
  price: number;
  /** Before the discount, if there was one. */
  regular?: number;
  /** Plain English food name (USDA style) for matching the nutrition catalog. */
  generic?: string;
  aisle?: Aisle;
}

export type ReceiptNotice =
  | { code: 'json_repaired' }
  | { code: 'total_mismatch'; sum: number; total: number }
  | { code: 'skipped'; n: number }
  | { code: 'no_price'; n: number }
  | { code: 'too_many' }
  | { code: 'no_date' }
  | { code: 'no_store' };

export interface ReceiptImport {
  problem?: 'no_data' | 'wrong_type' | 'not_a_receipt' | 'unreadable';
  otherType?: string;
  notices: ReceiptNotice[];
  store: StoreDraft | null;
  date?: string;
  currency?: string;
  total?: number;
  lines: ReceiptLine[];
  /** Deposits, bags, discounts not tied to a product …: not prices. */
  skipped: { text: string; kind: string; amount?: number }[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** A number, also written with a decimal comma ("2,29") or a currency sign. */
export function parseNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/[^\d.,-]/g, '');
  if (/,\d{1,3}$/.test(s) && !/\.\d{1,3}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return s && Number.isFinite(n) ? n : null;
}

const money = (v: unknown) => {
  const n = parseNumber(v);
  return n !== null && n > 0 && n <= 100000 ? Math.round(n * 1000) / 1000 : null;
};

function bi(v: unknown, max: number): { de?: string; en?: string } {
  if (typeof v === 'string') {
    const s = str(v, max);
    return s ? { en: s } : {};
  }
  if (!isObj(v)) return {};
  const out: { de?: string; en?: string } = {};
  const de = str(v.de, max);
  const en = str(v.en, max);
  if (de) out.de = de;
  if (en) out.en = en;
  return out;
}

/** "YYYY-MM-DD" or "DD.MM.YYYY" (also with two-digit year) → YYYY-MM-DD, if it is a real day not in the future. */
export function parseDay(v: unknown, today: string): string | undefined {
  const s = str(v, 20);
  let y: number, m: number, d: number;
  let hit = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(s))) {
    [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
    if (y < 100) y += 2000;
  } else return undefined;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const t = Date.UTC(y, m - 1, d);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== iso || iso > today) return undefined;
  return iso;
}

/** Pack size to g / ml / pieces. */
function packOf(size: unknown, unit: unknown): { size: number; unit: ProductUnit } | null {
  const n = parseNumber(size);
  if (n === null || n <= 0) return null;
  const u = str(unit, 10).toLowerCase().replace(/\.$/, '');
  const factor: Record<string, [ProductUnit, number]> = {
    g: ['g', 1],
    gr: ['g', 1],
    kg: ['g', 1000],
    mg: ['g', 0.001],
    ml: ['ml', 1],
    cl: ['ml', 10],
    dl: ['ml', 100],
    l: ['ml', 1000],
    piece: ['piece', 1],
    pieces: ['piece', 1],
    pcs: ['piece', 1],
    pc: ['piece', 1],
    stk: ['piece', 1],
    st: ['piece', 1],
    stück: ['piece', 1],
    x: ['piece', 1],
  };
  const f = factor[u];
  if (!f) return null;
  const v = Math.round(n * f[1] * 1000) / 1000;
  return v > 0 && v <= 100000 ? { size: v, unit: f[0] } : null;
}

const SKIP_KINDS = ['deposit', 'return', 'discount', 'bag', 'fee', 'payment', 'other'];

function findBlock(text: string): { block: Obj | null; other?: string; repaired: boolean } {
  let other: string | undefined;
  let i = text.indexOf('{');
  while (i !== -1) {
    const end = scanBalanced(text, i);
    if (end === -1) break;
    const parsed = tryParse(text.slice(i, end));
    if (parsed && isObj(parsed.value)) {
      const format = str(parsed.value.format, 40);
      if (format.startsWith('moleats.receipt') || (!format && 'items' in parsed.value && 'store' in parsed.value)) {
        return { block: parsed.value, repaired: parsed.repaired };
      }
      if (format.startsWith('moleats.')) other = format.replace(/^moleats\.|\.v\d+$/g, '');
      i = text.indexOf('{', end);
    } else {
      i = text.indexOf('{', i + 1);
    }
  }
  return { block: null, other, repaired: false };
}

export function parseReceiptAnswer(answer: string, today: string): ReceiptImport {
  const out: ReceiptImport = { notices: [], store: null, lines: [], skipped: [] };
  const found = findBlock(answer);
  if (!found.block) return { ...out, problem: found.other ? 'wrong_type' : 'no_data', otherType: found.other };
  const b = found.block;
  if (found.repaired) out.notices.push({ code: 'json_repaired' });
  const status = str(b.status, 30);
  if (status === 'not_a_receipt' || status === 'unreadable') return { ...out, problem: status };

  if (isObj(b.store)) {
    const chain = str(b.store.chain, 40) || str(b.store.name, 40);
    if (chain) {
      const s: StoreDraft = { chain };
      const branch = str(b.store.branch, 80);
      const address = str(b.store.address, 120);
      const postcode = str(b.store.postcode, 12);
      const city = str(b.store.city, 60);
      const country = str(b.store.country, 2).toUpperCase();
      if (branch) s.branch = branch;
      if (address) s.address = address;
      if (postcode) s.postcode = postcode;
      if (city) s.city = city;
      if (/^[A-Z]{2}$/.test(country)) s.country = country;
      out.store = s;
    }
  }
  if (!out.store) out.notices.push({ code: 'no_store' });
  out.date = parseDay(b.date, today);
  if (!out.date) out.notices.push({ code: 'no_date' });
  const currency = str(b.currency, 3).toUpperCase();
  if (/^[A-Z]{3}$/.test(currency)) out.currency = currency;
  const total = money(b.total);
  if (total) out.total = total;

  const items = Array.isArray(b.items) ? b.items.filter(isObj) : [];
  if (items.length > MAX_RECEIPT_LINES) out.notices.push({ code: 'too_many' });
  let noPrice = 0;
  for (const it of items.slice(0, MAX_RECEIPT_LINES)) {
    const text = str(it.text, 60);
    const kind = str(it.kind, 20).toLowerCase();
    const lineTotal = parseNumber(it.lineTotal ?? it.total);
    if (SKIP_KINDS.includes(kind)) {
      out.skipped.push({ text: text || kind, kind, ...(lineTotal !== null ? { amount: lineTotal } : {}) });
      continue;
    }
    const name = bi(it.name, 80);
    if (!name.de && !name.en && text) name.de = text;
    if (!name.de && !name.en) continue;
    const loose = it.loose === true;
    let qty = parseNumber(it.qty ?? (loose ? it.weight : undefined));
    if (qty === null || qty <= 0 || qty > 1000) qty = 1;
    let price = money(it.price);
    if (price === null && lineTotal !== null && lineTotal > 0) price = money(lineTotal / qty);
    if (price === null) {
      noPrice++;
      continue;
    }
    const line: ReceiptLine = { name, qty: Math.round(qty * 1000) / 1000, price };
    if (text) line.text = text;
    const brand = str(it.brand, 40);
    if (brand) line.brand = brand;
    if (loose) line.loose = true;
    else {
      const pack = packOf(it.size, it.unit);
      if (pack) Object.assign(line, pack);
    }
    const regular = money(it.regular);
    if (regular && regular > price) line.regular = regular;
    const generic = str(it.generic, 80);
    if (generic) line.generic = generic;
    const aisle = str(it.aisle, 20).toLowerCase();
    if (isAisle(aisle)) line.aisle = aisle;
    out.lines.push(line);
  }
  if (noPrice) out.notices.push({ code: 'no_price', n: noPrice });
  if (out.skipped.length) out.notices.push({ code: 'skipped', n: out.skipped.length });
  if (out.total && out.lines.length) {
    const sum = Math.round((receiptSum(out.lines) + out.skipped.reduce((s, x) => s + (x.amount ?? 0), 0)) * 100) / 100;
    if (Math.abs(sum - out.total) > 0.05) out.notices.push({ code: 'total_mismatch', sum, total: out.total });
  }
  return out;
}

/** What the lines cost together (price × quantity), rounded to cents. */
export function receiptSum(lines: Pick<ReceiptLine, 'price' | 'qty'>[]): number {
  return Math.round(lines.reduce((s, l) => s + Math.round(l.price * l.qty * 100) / 100, 0) * 100) / 100;
}
