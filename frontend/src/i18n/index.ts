import { effect, signal } from '@preact/signals';
import type { Lang, LText } from '../types';
import type { MessageKey } from './en';

type Dictionary = Record<MessageKey, string>;

/**
 * Only the active language is loaded (each dictionary is its own chunk); main.tsx waits for
 * `i18nReady` before the first render, and a language switch loads the other one first.
 */
const dictionaries: Partial<Record<Lang, Dictionary>> = {};
const loaders: Record<Lang, () => Promise<Dictionary>> = {
  en: () => import('./en').then((m) => m.en),
  de: () => import('./de').then((m) => m.de),
};
const STORAGE_KEY = 'moleats.lang';

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'de' || saved === 'en') return saved;
  } catch {
    /* storage blocked */
  }
  return (navigator.languages ?? [navigator.language]).some((l) => l?.toLowerCase().startsWith('de')) ? 'de' : 'en';
}

export const lang = signal<Lang>(initialLang());

/** Loads a language's messages (once). */
export async function loadLanguage(l: Lang): Promise<void> {
  if (!dictionaries[l]) dictionaries[l] = await loaders[l]();
}

/** Resolves when the messages of the starting language are there. */
export const i18nReady: Promise<void> = loadLanguage(lang.value);

/** Switches the language once its messages are loaded. */
export async function switchLanguage(l: Lang): Promise<void> {
  await loadLanguage(l);
  lang.value = l;
}

/** Whether the current language has a message for `key` (for keys built at run time). */
export const hasMessage = (key: string): boolean => key in (dictionaries[lang.value] ?? {});

effect(() => {
  document.documentElement.lang = lang.value;
  try {
    localStorage.setItem(STORAGE_KEY, lang.value);
  } catch {
    /* ignore */
  }
});

type Vars = Record<string, string | number>;
const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : text);

export function t(key: MessageKey, vars?: Vars): string {
  return fill(dictionaries[lang.value]?.[key] ?? key, vars);
}

/** Count-dependent message: uses "<base>.one" for 1, else "<base>.other". */
export function tn(base: string, n: number): string {
  return t(`${base}.${n === 1 ? 'one' : 'other'}` as MessageKey, { n });
}

/** Picks the current language from a bilingual text, falling back to the other one. */
export function lt(text: LText | undefined | null): string {
  if (!text) return '';
  if (typeof text === 'string') return text;
  const other: Lang = lang.value === 'de' ? 'en' : 'de';
  return text[lang.value] || text[other] || '';
}

/** Picks from a {en, de} label map. */
export function label(map: Record<string, { en: string; de: string }>, key: string): string {
  const entry = map[key];
  if (!entry) return key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return entry[lang.value];
}

export const locale = () => (lang.value === 'de' ? 'de-AT' : 'en-GB');

export function formatDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

/** "Mon 21 Dec" / "Mo., 21. Dez." (or with `long`: "Monday, 21 December"). */
export function formatDay(d: Date, long = false): string {
  return new Intl.DateTimeFormat(locale(), long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

export function formatRelative(ms: number): string {
  const diffS = Math.round((ms - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const abs = Math.abs(diffS);
  if (abs < 45) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffS / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffS / 3600), 'hour');
  return rtf.format(Math.round(diffS / 86400), 'day');
}

export function formatNumber(n: number, digits = 1): string {
  return new Intl.NumberFormat(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

/** Up to `digits` decimals, without trailing zeros ("203", "0.034"). */
export function formatDecimal(n: number, digits = 3): string {
  return new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(n);
}
