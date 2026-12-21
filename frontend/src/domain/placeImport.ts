/**
 * Using what an AI assistant found out about a restaurant (domain/menuImport.ts, format
 * moleats.restaurant.v1): filling the add form, and the changes offered for an existing place.
 * Pure: tested in logic.test.ts.
 */
import type { Lang } from '../types';
import type { Diet, LText, Place } from '../types';
import type { PlaceFacts } from './menuImport';
import { hoursText, normalizeHours, parseHours } from './openingHours';
import type { HoursWords, PlaceDraft } from './osm';

type Both = { de?: string; en?: string };
const inLang = (v: Both | undefined, lang: Lang) => (v ? (v[lang] ?? v[lang === 'de' ? 'en' : 'de'] ?? '') : '');

const TEXT_FIELDS = ['name', 'address', 'postcode', 'city', 'country', 'website', 'phone', 'cuisineDetail'] as const;

/** Fills the empty fields of the add form. → the new draft and the fields it filled. `words`: how the form writes hours. */
export function applyFacts(d: PlaceDraft, f: PlaceFacts, lang: Lang, words?: HoursWords): { draft: PlaceDraft; filled: string[] } {
  const next: PlaceDraft = { ...d, cuisines: [...d.cuisines], tags: [...d.tags] };
  const filled: string[] = [];
  for (const k of TEXT_FIELDS) {
    const v = f[k];
    if (v && !next[k].trim()) {
      next[k] = v;
      filled.push(k);
    }
  }
  if (!next.cuisines.length && f.cuisines.length) {
    next.cuisines = f.cuisines.slice(0, 6);
    filled.push('cuisines');
  }
  const newTags = f.tags.filter((x) => !next.tags.includes(x));
  if (newTags.length) {
    next.tags.push(...newTags);
    filled.push('tags');
  }
  if (next.priceLevel == null && f.priceLevel) {
    next.priceLevel = f.priceLevel;
    filled.push('priceLevel');
  }
  const note = inLang(f.description, lang);
  if (note && !next.note.trim()) {
    next.note = note.slice(0, 500);
    filled.push('note');
  }
  const hours = inLang(f.hours, lang);
  if (hours && !next.hours.trim()) {
    next.hours = hours.slice(0, 300);
    filled.push('hours');
  }
  const week = next.openingHours.trim() ? null : parseHours(f.openingHours);
  if (week) {
    next.openingHours = words ? hoursText(week, words) : f.openingHours!;
    filled.push('openingHours');
  }
  return { draft: next, filled };
}

/**
 * A text the form shows in one language, sent with its translation when the member left it as the
 * assistant wrote it; an edited text is sent alone (its translation would be stale).
 */
export function bilingual(text: string, ai: Both | undefined, lang: Lang): string | Both {
  const t = text.trim();
  if (!t || !ai || inLang(ai, lang).trim() !== t) return t;
  const out: Both = {};
  if (ai.de) out.de = ai.de.slice(0, 500);
  if (ai.en) out.en = ai.en.slice(0, 500);
  return out;
}

export type FactField =
  | (typeof TEXT_FIELDS)[number]
  | 'cuisines'
  | 'tags'
  | 'priceLevel'
  | 'note'
  | 'hours'
  | 'openingHours'
  | 'wiki'
  | 'dietEstimate';

export interface FactChange {
  field: FactField;
  /** Current value (as stored). */
  from: unknown;
  /** What place.update gets. */
  to: unknown;
  /** Checked at first: fills an empty field, or only adds (tags). */
  on: boolean;
}

const emptyVal = (v: unknown) =>
  v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Object.keys(v as object).length);
const looseText = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const sameSet = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x) => b.includes(x));
const sameText = (a: LText | undefined, b: Both) =>
  typeof a === 'string' ? looseText(a) === looseText(b.de) || looseText(a) === looseText(b.en) : looseText(a?.de) === looseText(b.de) && looseText(a?.en) === looseText(b.en);

/** What the assistant found that differs from the stored place. The name is never pre-checked. */
export function factChanges(p: Place, f: PlaceFacts): FactChange[] {
  const out: FactChange[] = [];
  const add = (field: FactField, from: unknown, to: unknown, on = emptyVal(from)) => out.push({ field, from, to, on });
  for (const k of TEXT_FIELDS) {
    const v = f[k];
    if (!v) continue;
    const cur = p[k] == null ? '' : String(p[k]);
    if (k === 'website' ? cur.replace(/\/$/, '') !== v.replace(/\/$/, '') : looseText(cur) !== looseText(v)) add(k, cur, v, k === 'name' ? false : undefined);
  }
  if (f.cuisines.length && !sameSet(p.cuisines, f.cuisines)) add('cuisines', p.cuisines ?? [], f.cuisines);
  const tags = [...(p.tags ?? []), ...f.tags.filter((x) => !(p.tags ?? []).includes(x))].slice(0, 12);
  if (tags.length > (p.tags ?? []).length) add('tags', p.tags ?? [], tags, true);
  if (f.priceLevel && p.priceSource !== 'menu' && f.priceLevel !== p.priceLevel) add('priceLevel', p.priceLevel ?? null, f.priceLevel);
  if (f.description && !sameText(p.note, f.description)) add('note', p.note ?? null, f.description);
  if (f.hours && !sameText(p.hours, f.hours)) add('hours', p.hours ?? null, f.hours);
  if (f.openingHours && f.openingHours !== normalizeHours(p.openingHours ?? '')) add('openingHours', p.openingHours ?? '', f.openingHours);
  if (f.wiki && f.wiki !== p.wiki) add('wiki', p.wiki ?? '', f.wiki);
  if (f.dietEstimate) {
    const cur = p.dietEstimate ?? {};
    const keys = Object.keys(f.dietEstimate) as Diet[];
    if (keys.some((k) => cur[k] !== f.dietEstimate![k])) add('dietEstimate', p.dietEstimate ?? null, { ...cur, ...f.dietEstimate });
  }
  return out;
}
