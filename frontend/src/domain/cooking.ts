import { stem } from './kitchen';

/** A duration found in a step ("10 min", "1 Std. 20 Min.", "5–7 minutes"): where it is and how long. */
export interface StepTimer {
  /** Seconds (the lower end of a range: check early). */
  seconds: number;
  /** The words as written. */
  text: string;
  start: number;
  end: number;
}

const NUM = String.raw`(\d+(?:[.,]\d+)?(?:\s*[½¼¾])?|[½¼¾])`;
const UNITS: [RegExp, number][] = [
  [/^(h|hr|hrs|hour|hours|std\.?|stunde|stunden)$/i, 3600],
  [/^(m|min\.?|mins|minute|minutes|minuten)$/i, 60],
  [/^(s|sec|secs|second|seconds|sek\.?|sekunde|sekunden)$/i, 1],
];
const UNIT = String.raw`(hours|hour|hrs|hr|h|stunden|stunde|std\.?|minutes|minute|minuten|mins|min\.?|m|seconds|second|secs|sec|sekunden|sekunde|sek\.?|s)`;
// "10 min", "10-12 Minuten", "10 to 12 minutes", "1 ½ hours" – not followed by a letter ("2 small onions").
const DURATION = new RegExp(String.raw`${NUM}(?:\s*(?:–|-|to|bis|or|oder)\s*${NUM})?\s*${UNIT}(?![\p{L}])`, 'giu');
const WORDS: [RegExp, number][] = [
  [/\b(half an hour|a half hour|eine halbe stunde|einer halben stunde)\b/giu, 1800],
  [/\b(an hour|one hour|eine stunde|einer stunde)\b/giu, 3600],
  [/\b(a minute|one minute|eine minute|einer minute)\b/giu, 60],
];
const MAX = 24 * 3600;

function number(s: string): number {
  const frac: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75 };
  const m = /^(\d+(?:[.,]\d+)?)?\s*([½¼¾])?$/.exec(s.trim());
  if (!m) return NaN;
  return (m[1] ? Number(m[1].replace(',', '.')) : 0) + (m[2] ? frac[m[2]] : 0);
}

const unitSeconds = (u: string) => UNITS.find(([re]) => re.test(u))?.[1] ?? 0;

/** Durations in a step, in order; "1 h 20 min" counts as one. */
export function findTimers(text: string): StepTimer[] {
  const found: StepTimer[] = [];
  for (const m of text.matchAll(DURATION)) {
    const per = unitSeconds(m[3]);
    const n = number(m[1]);
    if (!per || !(n > 0)) continue;
    found.push({ seconds: Math.round(n * per), text: m[0], start: m.index!, end: m.index! + m[0].length });
  }
  for (const [re, seconds] of WORDS) {
    for (const m of text.matchAll(re)) {
      if (found.some((f) => m.index! < f.end && f.start < m.index! + m[0].length)) continue;
      found.push({ seconds, text: m[0], start: m.index!, end: m.index! + m[0].length });
    }
  }
  found.sort((a, b) => a.start - b.start);
  // "1 Std. 20 Min." / "1 hour and 20 minutes": one timer
  const merged: StepTimer[] = [];
  for (const f of found) {
    const prev = merged[merged.length - 1];
    const gap = prev ? text.slice(prev.end, f.start) : '';
    if (prev && prev.seconds >= 3600 && f.seconds < 3600 && /^\s*(,|and|und)?\s*$/i.test(gap)) {
      merged[merged.length - 1] = { seconds: prev.seconds + f.seconds, text: text.slice(prev.start, f.end), start: prev.start, end: f.end };
    } else merged.push(f);
  }
  return merged.filter((f) => f.seconds <= MAX);
}

const wordsOf = (s: string) => (s.toLowerCase().match(/[\p{L}]+/gu) ?? []).filter((w) => w.length >= 3).map(stem);

/**
 * Which ingredients a step mentions: the whole name, or its last word ("olive oil" → "Heat the oil").
 * Returns their indexes in `names`.
 */
export function stepIngredients(step: string, names: string[]): number[] {
  const words = new Set(wordsOf(step));
  const out: number[] = [];
  names.forEach((name, i) => {
    const w = wordsOf(name.split(',')[0]);
    if (!w.length) return;
    if (w.every((x) => words.has(x)) || words.has(w[w.length - 1])) out.push(i);
  });
  return out;
}

/** "9:05" / "1:02:30". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
