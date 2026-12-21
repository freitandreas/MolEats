/**
 * Reads a menu (format moleats.menu.v1) or a whole restaurant with its menu and picture links
 * (moleats.restaurant.v1) from an LLM answer, tolerantly:
 * - finds the JSON inside chat text or code fences, also several blocks (continued answers);
 * - repairs common slips (trailing commas, typographic quotes) and says so;
 * - keeps the complete dishes of an answer that was cut off, so the member can ask for the rest;
 * - normalises prices ("14,50 €" → 14.5), courses, diet flags and Wikipedia titles.
 * Pure (no browser APIs): tested in logic.test.ts.
 */
import { DIETS, type Course, type Diet, type DietFlag, type MenuSource } from '../types';
import { TAGS } from './labels';
import { normalizeHours } from './openingHours';
import { cuisineKey } from './osm';

export const MENU_FORMAT = 'moleats.menu.v1';
export const RESTAURANT_FORMAT = 'moleats.restaurant.v1';
export const MAX_IMPORT_DISHES = 300;
export const MAX_IMPORT_PICTURES = 40;

export interface ImportDish {
  nameOrig: string;
  name?: { de?: string; en?: string };
  description?: { de?: string; en?: string };
  section?: { orig?: string; de?: string; en?: string };
  course: Course;
  price: number | null;
  diet: Partial<Record<Diet, DietFlag>>;
  ingredients: { de?: string; en?: string; wiki?: string }[];
  conceptKey?: string;
  /** Link to a picture of the dish the assistant found. */
  picture?: string;
  /** Picture of the dish's Wikipedia article (set when the titles are checked). */
  image?: string;
  issues: DishIssue[];
}

type Both = { de?: string; en?: string };

/** What the assistant found out about the restaurant (format moleats.restaurant.v1). */
export interface PlaceFacts {
  name?: string;
  address?: string;
  postcode?: string;
  city?: string;
  country?: string;
  website?: string;
  phone?: string;
  cuisines: string[];
  cuisineDetail?: string;
  tags: string[];
  priceLevel?: number;
  description?: Both;
  /** Notes on the opening hours (what openingHours cannot say). */
  hours?: Both;
  /** Opening hours in the stored form (domain/openingHours.ts). */
  openingHours?: string;
  wiki?: string;
  dietEstimate?: Partial<Record<Diet, number>>;
}

/** A picture link from the answer, for the restaurant or (by original name) one of its dishes. */
export interface ImportPicture {
  url: string;
  dish?: string;
}

export type DishIssue = 'price_missing' | 'price_range' | 'course_unknown' | 'name_from_translation';

export interface MenuMeta {
  name?: string;
  currency: string;
  menuDate?: string;
  priceLevel?: number;
  sources: MenuSource[];
}

/** Stops the import. */
export type ImportProblem =
  | 'no_data'
  | 'wrong_type'
  | 'cannot_browse'
  | 'menu_not_found'
  | 'restaurant_not_found'
  | 'not_a_menu'
  | 'no_dishes';

/** Shown, import still possible. */
export type ImportNotice =
  | { code: 'truncated'; n: number; last: string }
  | { code: 'partial'; n: number; last: string }
  | { code: 'prices_converted'; n: number }
  | { code: 'json_repaired' }
  | { code: 'dropped'; n: number }
  | { code: 'too_many'; n: number }
  | { code: 'currency_missing'; currency: string }
  | { code: 'parts'; n: number }
  | { code: 'no_menu' };

export interface ImportResult {
  /** A menu only, or a whole restaurant (facts, pictures and maybe a menu). */
  kind: 'menu' | 'restaurant';
  problem?: ImportProblem;
  /** For wrong_type: what it is instead (e.g. "recipe"). */
  otherType?: string;
  notices: ImportNotice[];
  meta: MenuMeta;
  dishes: ImportDish[];
  place?: PlaceFacts;
  pictures: ImportPicture[];
  /** Cut off or marked partial: the rest can be pasted as a further answer. */
  incomplete: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/* ---------- finding JSON in chat text ---------- */

/** Index after the bracket that closes the one at `start` (strings respected), or -1 if the text ends first. */
export function scanBalanced(s: string, start: number): number {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/** JSON.parse, then with repairs. `repaired` tells whether a repair was needed. */
export function tryParse(text: string): { value: unknown; repaired: boolean } | null {
  try {
    return { value: JSON.parse(text), repaired: false };
  } catch {
    /* try repairs */
  }
  const noTrailing = text.replace(/,(\s*[}\]])/g, '$1');
  try {
    return { value: JSON.parse(noTrailing), repaired: true };
  } catch {
    /* next */
  }
  try {
    return { value: JSON.parse(noTrailing.replace(/[\u201c\u201d\u201e\u201f]/g, '"')), repaired: true };
  } catch {
    return null;
  }
}

interface Found {
  blocks: Obj[];
  repaired: boolean;
  /** Salvaged from an answer that stops in the middle. */
  truncated: { header: Obj; dishes: Obj[] } | null;
}

function findBlocks(text: string): Found {
  const out: Found = { blocks: [], repaired: false, truncated: null };
  let i = text.indexOf('{');
  while (i !== -1) {
    const end = scanBalanced(text, i);
    if (end === -1) {
      if (/"(dishes|format)"\s*:/.test(text.slice(i))) out.truncated = salvage(text.slice(i), out);
      break;
    }
    const parsed = tryParse(text.slice(i, end));
    if (parsed && isObj(parsed.value) && ('dishes' in parsed.value || 'format' in parsed.value)) {
      out.blocks.push(parsed.value);
      out.repaired ||= parsed.repaired;
      i = text.indexOf('{', end);
    } else {
      i = text.indexOf('{', i + 1);
    }
  }
  return out;
}

/** Complete parts of a cut-off block: format, status, restaurant, sources and every complete dish. */
function salvage(text: string, found: Found): { header: Obj; dishes: Obj[] } {
  const header: Obj = {};
  const str = (key: string) => new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`).exec(text)?.[1];
  if (str('format')) header.format = str('format');
  if (str('status')) header.status = str('status');
  for (const key of ['restaurant', 'sources', 'pictures']) {
    const m = new RegExp(`"${key}"\\s*:\\s*([\\[{])`).exec(text);
    if (!m) continue;
    const start = m.index + m[0].length - 1;
    const end = scanBalanced(text, start);
    const parsed = end === -1 ? null : tryParse(text.slice(start, end));
    if (parsed) header[key] = parsed.value;
  }
  const dishes: Obj[] = [];
  const m = /"dishes"\s*:\s*\[/.exec(text);
  if (m) {
    let i = m.index + m[0].length;
    for (;;) {
      while (i < text.length && /[\s,]/.test(text[i])) i++;
      if (text[i] !== '{') break;
      const end = scanBalanced(text, i);
      if (end === -1) break;
      const parsed = tryParse(text.slice(i, end));
      if (parsed && isObj(parsed.value)) {
        dishes.push(parsed.value);
        found.repaired ||= parsed.repaired;
      }
      i = end;
    }
  }
  return { header, dishes };
}

/* ---------- normalising values ---------- */

function text(v: unknown, max: number): string {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function names<K extends string>(v: unknown, max: number, keys: K[]): Partial<Record<K, string>> | undefined {
  if (typeof v === 'string') {
    const s = text(v, max);
    if (!s) return undefined;
    const out: Partial<Record<K, string>> = {};
    for (const k of keys) if (k !== 'orig') out[k] = s;
    if (keys.includes('orig' as K)) out['orig' as K] = s;
    return out;
  }
  if (!isObj(v)) return undefined;
  const out: Partial<Record<K, string>> = {};
  for (const k of keys) {
    const s = text(v[k], max);
    if (s) out[k] = s;
  }
  return Object.keys(out).length ? out : undefined;
}

export function wikiTitle(v: unknown): string {
  const s = text(v, 200).replace(/_/g, ' ').replace(/^https?:\/\/\w+\.wikipedia\.org\/wiki\//i, '');
  let t = s;
  try {
    t = decodeURIComponent(s).replace(/_/g, ' ');
  } catch {
    /* keep */
  }
  if (!t || t.length > 120 || /[#<>[\]{}|]/.test(t)) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Price from a number or text such as "14,50 €", "€ 9.90", "1.200 ¥", "9,-". */
export function parsePrice(v: unknown): { value: number | null; converted: boolean; range: boolean } {
  if (typeof v === 'number') return { value: Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null, converted: false, range: false };
  if (typeof v !== 'string') return { value: null, converted: false, range: false };
  const range = /\d\s*[-–—/]\s*\d/.test(v.replace(/,-/g, ''));
  const m = /\d[\d.,'\s]*/.exec(v.replace(/,-/g, '').replace(/\u00a0/g, ' '));
  if (!m) return { value: null, converted: false, range: false };
  let s = m[0].replace(/[\s']/g, '').replace(/[.,]$/, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, ''); // thousands separators
  else if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? { value: Math.round(n * 100) / 100, converted: true, range } : { value: null, converted: false, range };
}

const COURSE_WORDS: Record<string, Course> = {
  starter: 'starter', starters: 'starter', appetizer: 'starter', appetiser: 'starter', vorspeise: 'starter', soup: 'starter',
  suppe: 'starter', salad: 'starter', salat: 'starter',
  main: 'main', mains: 'main', 'main course': 'main', main_course: 'main', hauptspeise: 'main', hauptgericht: 'main', entree: 'main', entrée: 'main',
  side: 'side', sides: 'side', 'side dish': 'side', side_dish: 'side', beilage: 'side', beilagen: 'side',
  dessert: 'dessert', desserts: 'dessert', nachspeise: 'dessert', nachtisch: 'dessert', sweet: 'dessert',
  drink: 'drink', drinks: 'drink', beverage: 'drink', beverages: 'drink', getränk: 'drink', getränke: 'drink',
};

function course(v: unknown): Course | null {
  return COURSE_WORDS[text(v, 30).toLowerCase()] ?? null;
}

const DIET_KEYS: Record<string, Diet> = {
  vegan: 'vegan', vegetarian: 'vegetarian', vegetarisch: 'vegetarian', gluten_free: 'gluten_free', 'gluten-free': 'gluten_free',
  glutenfree: 'gluten_free', glutenfrei: 'gluten_free', lactose_free: 'lactose_free', 'lactose-free': 'lactose_free',
  lactosefree: 'lactose_free', laktosefrei: 'lactose_free', dairy_free: 'lactose_free', 'dairy-free': 'lactose_free', halal: 'halal',
};

function flag(v: unknown): DietFlag {
  if (v === true) return 'yes';
  if (v === false) return 'no';
  const s = text(v, 30).toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'yes' || s === 'ja' || s === 'true') return 'yes';
  if (s === 'no' || s === 'nein' || s === 'false') return 'no';
  if (s === 'on_request' || s === 'auf_anfrage' || s === 'onrequest' || s === 'possible') return 'on_request';
  return 'unknown';
}

function diet(v: unknown): Partial<Record<Diet, DietFlag>> {
  const out: Partial<Record<Diet, DietFlag>> = {};
  if (!isObj(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    const d = DIET_KEYS[k.toLowerCase()] ?? DIET_KEYS[k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()];
    if (d) out[d] = flag(val);
  }
  for (const d of DIETS) out[d] ??= 'unknown';
  return out;
}

function menuDate(v: unknown): string | undefined {
  const s = text(v, 20);
  return /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/.test(s) ? s : undefined;
}

function sources(v: unknown): MenuSource[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 10)
    .map((s): MenuSource | null => {
      if (typeof s === 'string') return /^https?:\/\//i.test(s.trim()) ? { url: s.trim().slice(0, 300) } : { note: text(s, 200) };
      if (!isObj(s)) return null;
      const out: MenuSource = {};
      const url = text(s.url, 300);
      if (/^https?:\/\/[^\s<>"'`]+$/i.test(url)) out.url = url;
      const date = menuDate(s.date);
      if (date) out.date = date;
      const note = text(s.note ?? s.title, 200);
      if (note) out.note = note;
      return Object.keys(out).length ? out : null;
    })
    .filter((s): s is MenuSource => !!s);
}

function dish(o: Obj, stats: { converted: number }): ImportDish | null {
  const issues: DishIssue[] = [];
  const name = names(o.name, 120, ['de', 'en']);
  let nameOrig = text(o.nameOrig ?? o.orig ?? o.original, 120);
  if (!nameOrig) {
    nameOrig = name?.en || name?.de || '';
    if (!nameOrig) return null;
    issues.push('name_from_translation');
  }
  const p = parsePrice(o.price);
  if (p.converted) stats.converted++;
  if (p.value === null) issues.push('price_missing');
  if (p.range) issues.push('price_range');
  let c = course(o.course);
  if (!c) {
    c = 'main';
    issues.push('course_unknown');
  }
  const ingredients = (Array.isArray(o.ingredients) ? o.ingredients : [])
    .slice(0, 40)
    .map((x) => {
      if (typeof x === 'string') return { en: text(x, 80) };
      if (!isObj(x)) return null;
      const item: { de?: string; en?: string; wiki?: string } = { ...(names(x, 80, ['de', 'en']) ?? {}) };
      const w = wikiTitle(x.wiki);
      if (w) item.wiki = w;
      return item.de || item.en ? item : null;
    })
    .filter((x): x is { de?: string; en?: string; wiki?: string } => !!x && !!(x.de || x.en));
  const out: ImportDish = { nameOrig, course: c, price: p.value, diet: diet(o.diet), ingredients, issues };
  if (name) out.name = name;
  const description = names(o.description, 500, ['de', 'en']);
  if (description) out.description = description;
  const section = names(o.section, 80, ['orig', 'de', 'en']);
  if (section) out.section = section;
  const concept = wikiTitle(o.conceptKey ?? o.concept);
  if (concept) out.conceptKey = concept;
  const picture = pictureUrl(o.picture ?? o.image);
  if (picture) out.picture = picture;
  return out;
}

/** A web link that may be a photo (no SVG or GIF), or ''. */
function pictureUrl(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length <= 500 && /^https?:\/\/[^\s<>"'`\\]+$/i.test(s) && !/\.(svg|gif|ico)(\?|#|$)/i.test(s) ? s : '';
}

function pictures(blocks: Obj[], dishes: ImportDish[]): ImportPicture[] {
  const out: ImportPicture[] = [];
  const seen = new Set<string>();
  const add = (url: string, dish?: string) => {
    if (!url || seen.has(url) || out.length >= MAX_IMPORT_PICTURES) return;
    seen.add(url);
    out.push(dish ? { url, dish } : { url });
  };
  for (const b of blocks) {
    for (const p of Array.isArray(b.pictures) ? b.pictures.slice(0, 80) : []) {
      if (typeof p === 'string') add(pictureUrl(p));
      else if (isObj(p)) add(pictureUrl(p.url ?? p.src), text(p.dish, 120) || undefined);
    }
  }
  for (const d of dishes) if (d.picture) add(d.picture, d.nameOrig);
  return out;
}

const DIGITS = /^[+0-9 ()/.-]{3,40}$/;

function placeFacts(o: Obj): PlaceFacts {
  const out: PlaceFacts = { cuisines: [], tags: [] };
  const name = text(o.name, 100);
  if (name) out.name = name;
  const address = text(o.address ?? o.street, 150);
  if (address) out.address = address;
  const postcode = text(o.postcode ?? o.zip, 12);
  if (postcode) out.postcode = postcode;
  const city = text(o.city, 80);
  if (city) out.city = city;
  const country = text(o.country ?? o.countryCode, 10).toUpperCase();
  if (/^[A-Z]{2}$/.test(country)) out.country = country;
  const website = text(o.website ?? o.url, 300);
  if (/^https?:\/\/[^\s<>"'`]+$/i.test(website)) out.website = website;
  const phone = text(o.phone, 40);
  if (DIGITS.test(phone)) out.phone = phone;
  const other: string[] = [];
  for (const c of Array.isArray(o.cuisines) ? o.cuisines : typeof o.cuisines === 'string' ? o.cuisines.split(/[,;]/) : []) {
    const raw = text(c, 40);
    const key = cuisineKey(raw);
    if (key && !out.cuisines.includes(key)) out.cuisines.push(key);
    else if (key === undefined && raw) other.push(raw.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()));
  }
  out.cuisines = out.cuisines.slice(0, 6);
  const detail = text(o.cuisineDetail, 80) || other.join(', ').slice(0, 80);
  if (detail) out.cuisineDetail = detail;
  for (const tg of Array.isArray(o.tags) ? o.tags : []) {
    const key = text(tg, 40).toLowerCase().replace(/[\s-]+/g, '_');
    if (TAGS[key] && !out.tags.includes(key)) out.tags.push(key);
  }
  const level = Number(o.priceLevel);
  if (Number.isInteger(level) && level >= 1 && level <= 4) out.priceLevel = level;
  const description = names(o.description, 500, ['de', 'en']);
  if (description) out.description = description;
  const notes = names(o.hours ?? (isObj(o.openingHours) ? o.openingHours : undefined), 300, ['de', 'en']);
  const fromNotes = notes && (normalizeHours(notes.en ?? '') ?? normalizeHours(notes.de ?? ''));
  const opening = (typeof o.openingHours === 'string' && normalizeHours(o.openingHours)) || fromNotes;
  if (opening) out.openingHours = opening;
  if (notes && fromNotes !== opening) out.hours = notes; // a note that only repeats the hours is left out
  const wiki = wikiTitle(o.wikipedia ?? o.wiki);
  if (wiki) out.wiki = wiki;
  if (isObj(o.dietEstimate)) {
    const est: Partial<Record<Diet, number>> = {};
    for (const [k, v] of Object.entries(o.dietEstimate)) {
      const d = DIET_KEYS[k.toLowerCase()] ?? DIET_KEYS[k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()];
      const n = Number(v);
      if (d && Number.isInteger(n) && n >= 1 && n <= 5) est[d] = n;
    }
    if (Object.keys(est).length) out.dietEstimate = est;
  }
  return out;
}

/* ---------- the whole answer ---------- */

/** `defaultCurrency` is used when the answer names none (from the restaurant's country). */
export function parseMenuAnswer(answer: string, defaultCurrency: string): ImportResult {
  const found = findBlocks(answer);
  const result: ImportResult = { kind: 'menu', notices: [], meta: { currency: defaultCurrency, sources: [] }, dishes: [], pictures: [], incomplete: false };
  const blocks = [...found.blocks];
  if (found.truncated) blocks.push({ ...found.truncated.header, dishes: found.truncated.dishes, __truncated: true });
  if (!blocks.length) return { ...result, problem: 'no_data' };

  const formats = blocks.map((b) => text(b.format, 40)).filter(Boolean);
  const other = formats.find((f) => !f.startsWith('moleats.menu') && !f.startsWith('moleats.restaurant'));
  if (other) return { ...result, problem: 'wrong_type', otherType: other.replace(/^moleats\.|\.v\d+$/g, '') };
  if (formats.some((f) => f.startsWith('moleats.restaurant'))) result.kind = 'restaurant';

  const rawDishes = blocks.flatMap((b) => (Array.isArray(b.dishes) ? b.dishes.filter(isObj) : []));
  const status = blocks.map((b) => text(b.status, 30)).find((s) => s && s !== 'ok' && s !== 'partial');
  const restaurant = blocks.map((b) => b.restaurant).find(isObj) ?? {};
  if (result.kind === 'restaurant') {
    if (status === 'cannot_browse' || status === 'restaurant_not_found') return { ...result, problem: status };
    const facts = placeFacts(restaurant);
    if (!facts.name && !rawDishes.length) return { ...result, problem: found.truncated ? 'no_data' : 'restaurant_not_found' };
    result.place = facts;
  } else if (!rawDishes.length) {
    if (status === 'cannot_browse' || status === 'menu_not_found' || status === 'not_a_menu') return { ...result, problem: status };
    return { ...result, problem: found.truncated ? 'no_data' : 'no_dishes' };
  }

  const currency = text(restaurant.currency, 10).toUpperCase();
  if (/^[A-Z]{3}$/.test(currency)) result.meta.currency = currency;
  else if (rawDishes.length) result.notices.push({ code: 'currency_missing', currency: defaultCurrency });
  const date = menuDate(restaurant.menuDate);
  if (date) result.meta.menuDate = date;
  const level = Number(restaurant.priceLevel);
  if (Number.isInteger(level) && level >= 1 && level <= 4) result.meta.priceLevel = level;
  const nm = text(restaurant.name, 120);
  if (nm) result.meta.name = nm;
  result.meta.sources = blocks.flatMap((b) => sources(b.sources)).slice(0, 10);

  const stats = { converted: 0 };
  const dishes = rawDishes.map((o) => dish(o, stats));
  const kept = dishes.filter((d): d is ImportDish => !!d);
  if (kept.length < dishes.length) result.notices.push({ code: 'dropped', n: dishes.length - kept.length });
  if (kept.length > MAX_IMPORT_DISHES) {
    result.notices.push({ code: 'too_many', n: kept.length });
    kept.length = MAX_IMPORT_DISHES;
  }
  result.dishes = kept;
  result.pictures = pictures(blocks, kept);
  if (!kept.length) {
    if (result.kind === 'menu') return { ...result, problem: 'no_dishes' };
    result.notices.push({ code: 'no_menu' });
  }

  const last = kept[kept.length - 1]?.nameOrig ?? '';
  if (found.truncated && kept.length) {
    result.incomplete = true;
    result.notices.unshift({ code: 'truncated', n: kept.length, last });
  } else if (blocks[blocks.length - 1].status === 'partial' && kept.length) {
    result.incomplete = true;
    result.notices.unshift({ code: 'partial', n: kept.length, last });
  }
  if (blocks.length > 1) result.notices.push({ code: 'parts', n: blocks.length });
  if (found.repaired) result.notices.push({ code: 'json_repaired' });
  if (stats.converted) result.notices.push({ code: 'prices_converted', n: stats.converted });
  return result;
}

/** Joins a further answer (the rest of a cut-off menu) to what was read before. */
export function appendAnswer(prev: ImportResult, next: ImportResult): ImportResult {
  const seen = new Set(prev.dishes.map((d) => `${d.nameOrig}|${d.price}`));
  const added = next.dishes.filter((d) => !seen.has(`${d.nameOrig}|${d.price}`));
  return {
    ...prev,
    dishes: [...prev.dishes, ...added].slice(0, MAX_IMPORT_DISHES),
    incomplete: next.incomplete,
    notices: [
      ...next.notices.filter((n) => n.code === 'truncated' || n.code === 'partial'),
      ...prev.notices.filter((n) => n.code !== 'truncated' && n.code !== 'partial' && (n.code !== 'no_menu' || !added.length)),
    ],
    meta: { ...prev.meta, sources: [...prev.meta.sources, ...next.meta.sources].slice(0, 10) },
    place: prev.place ?? next.place,
    pictures: [...prev.pictures, ...next.pictures.filter((p) => !prev.pictures.some((q) => q.url === p.url))].slice(0, MAX_IMPORT_PICTURES),
  };
}

/** What the server expects for one dish. */
export function toServerDish(d: ImportDish) {
  const diet: Partial<Record<Diet, DietFlag>> = {};
  for (const k of DIETS) if (d.diet[k] && d.diet[k] !== 'unknown') diet[k] = d.diet[k];
  return {
    nameOrig: d.nameOrig,
    name: d.name,
    description: d.description,
    section: d.section,
    course: d.course,
    price: d.price,
    diet,
    ingredients: d.ingredients.length ? d.ingredients : undefined,
    conceptKey: d.conceptKey,
    image: d.image,
  };
}

/** The dish pictures among the answer's picture links, for place.importPictures after the menu is saved. */
export function dishPictures(r: ImportResult): ImportPicture[] {
  const names = new Set(r.dishes.map((d) => d.nameOrig.toLowerCase()));
  return r.pictures.filter((p) => p.dish && names.has(p.dish.toLowerCase()));
}

/** Pictures of the restaurant; a picture for a dish that is not on the menu counts as one of the restaurant. */
export function placePictures(r: ImportResult): ImportPicture[] {
  const names = new Set(r.dishes.map((d) => d.nameOrig.toLowerCase()));
  return r.pictures.filter((p) => !p.dish || !names.has(p.dish.toLowerCase())).map((p) => ({ url: p.url }));
}
