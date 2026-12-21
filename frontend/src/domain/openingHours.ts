/**
 * Opening hours. Stored as a small part of OpenStreetMap's opening_hours syntax
 * ("Tu-Su 11:30-22:00; Mo off"): weekdays, one or more times a day (also past midnight), off, 24/7.
 * `parseHours` also reads what people and assistants write in English or German
 * ("Di–So 11–22 Uhr, Mo Ruhetag", "Mon–Fri 11.30am–2.30pm & 5.30–10pm"). Anything it does not
 * understand completely (seasons, "kitchen until 21:30", "from 18:00") gives null, never a guess.
 * Pure: tested in hours.test.ts.
 */

/**
 * Open times per weekday (0 = Monday … 6 = Sunday) as [start, end] in minutes after that day's
 * midnight; an end after 1440 runs into the next day ("Fr 18:00-02:00" → [1080, 1560]).
 */
export type Week = [number, number][][];

const DAY = 1440;
const WEEK = 7 * DAY;
const ALL = [0, 1, 2, 3, 4, 5, 6];
const OSM_DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
/** Most times one day may have. */
const MAX_PER_DAY = 6;

const DAY_WORDS = new Map<string, number>();
[
  ['mo', 'mon', 'monday', 'montag'],
  ['tu', 'tue', 'tues', 'tuesday', 'di', 'dienstag'],
  ['we', 'wed', 'wednesday', 'mi', 'mittwoch'],
  ['th', 'thu', 'thur', 'thurs', 'thursday', 'do', 'don', 'donnerstag'],
  ['fr', 'fri', 'friday', 'freitag'],
  ['sa', 'sat', 'saturday', 'samstag', 'sonnabend'],
  ['su', 'sun', 'sunday', 'so', 'sonntag'],
].forEach((words, i) => words.forEach((w) => DAY_WORDS.set(w, i)));

const GROUPS: Record<string, number[]> = {
  daily: ALL, täglich: ALL, taeglich: ALL, tgl: ALL, everyday: ALL,
  weekdays: [0, 1, 2, 3, 4], wochentags: [0, 1, 2, 3, 4],
  weekend: [5, 6], weekends: [5, 6], wochenende: [5, 6],
};
const OFF = new Set(['off', 'closed', 'geschlossen', 'ruhetag', 'ruhetage', 'zu']);
const HOLIDAY = new Set(['ph', 'holiday', 'holidays', 'feiertag', 'feiertage', 'feiertagen', 'feiertags']);
const AND = new Set(['and', 'und', 'sowie']);
const TO = new Set(['to', 'till', 'until', 'bis', 'through', 'thru']);
/** Words that add nothing ("open from 11 to 22", "Öffnungszeiten: Montag bis Freitag von 11 bis 22 Uhr"). */
const NOISE = new Set([
  'from', 'von', 'ab', 'open', 'opened', 'opens', 'geöffnet', 'geoeffnet', 'offen', 'opening', 'hours', 'öffnungszeiten',
  'oeffnungszeiten', 'uhr', 'am', 'an', 'on', 'at', 'um', 'the', 'jeweils', 'only', 'nur', 'public', 'bank',
]);

type Tok =
  | { k: 'day'; days: number[]; single: boolean }
  | { k: 'ph' }
  | { k: 'time'; min: number; ampm?: 'am' | 'pm' }
  | { k: 'full' }
  | { k: 'always' }
  | { k: 'dash' }
  | { k: 'list' }
  | { k: 'sep' }
  | { k: 'colon' }
  | { k: 'off' };

const TIME = /^(\d{1,2})(?:([:.h])(\d{2}))?(?:\s*(a\.?m\.?|p\.?m\.?|uhr|hours|hrs|hr|h|stunden|std\.?)(?![\p{L}\d]))?(?![\p{L}\d])/u;
const WORD = /^[\p{L}]+\.?/u;

function tokenize(text: string): Tok[] | null {
  let s = text
    .toLowerCase()
    .replace(/[–—‒−]/g, '-')
    .replace(/\bsonn-\s*(?:und|&)\s*/g, 'so und ') // "Sonn- und Feiertage"
    .replace(/\b(?:every ?day|jeden tag|all week|7 days(?: a week)?|seven days(?: a week)?)\b/g, 'daily')
    .replace(/\b(?:rund um die uhr|around the clock)\b/g, ' 24/7 ');
  const out: Tok[] = [];
  while ((s = s.replace(/^\s+/, ''))) {
    if (s.startsWith('24/7')) {
      out.push({ k: 'always' });
      s = s.slice(4);
      continue;
    }
    const tm = TIME.exec(s);
    if (tm) {
      const h = Number(tm[1]);
      const m = tm[3] ? Number(tm[3]) : 0;
      if (tm[2] === '.' && !tm[3]) return null;
      const suffix = (tm[4] ?? '').replace(/\./g, '');
      // "24 hours", "24h" that is not the end of a range: open all day
      if (h === 24 && !tm[3] && /^(h|hr|hrs|hours|stunden|std)$/.test(suffix) && out[out.length - 1]?.k !== 'dash' && !/^\s*-/.test(s.slice(tm[0].length))) {
        out.push({ k: 'full' });
      } else {
        const ampm = suffix === 'am' || suffix === 'pm' ? suffix : undefined;
        if (m > 59 || h > 24 || (h === 24 && m) || (ampm && (h < 1 || h > 12))) return null;
        const hour = ampm ? (h % 12) + (ampm === 'pm' ? 12 : 0) : h;
        out.push({ k: 'time', min: hour * 60 + m, ampm });
      }
      s = s.slice(tm[0].length);
      continue;
    }
    const c = s[0];
    if (c === '-') out.push({ k: 'dash' });
    else if (c === ',' || c === '&' || c === '+' || c === '/') out.push({ k: 'list' });
    else if (c === ';' || c === '|' || c === '.' || c === '\n') out.push({ k: 'sep' });
    else if (c === ':') out.push({ k: 'colon' });
    else {
      const wm = WORD.exec(s);
      if (!wm) return null;
      const w = wm[0].replace(/\.$/, '');
      const tok = wordToken(w);
      if (tok === null) return null;
      if (tok !== undefined) out.push(tok);
      s = s.slice(wm[0].length);
      continue;
    }
    s = s.slice(1);
  }
  return out;
}

/** A token, undefined for a word that adds nothing, null for one not understood. */
function wordToken(w: string): Tok | undefined | null {
  const day = DAY_WORDS.get(w) ?? (w.endsWith('s') ? DAY_WORDS.get(w.slice(0, -1)) : undefined); // "montags", "sundays"
  if (day !== undefined) return { k: 'day', days: [day], single: true };
  if (GROUPS[w]) return { k: 'day', days: GROUPS[w], single: false };
  if (OFF.has(w)) return { k: 'off' };
  if (HOLIDAY.has(w)) return { k: 'ph' };
  if (AND.has(w)) return { k: 'list' };
  if (TO.has(w)) return { k: 'dash' };
  if (w === 'noon' || w === 'mittag') return { k: 'time', min: 720 };
  if (w === 'midnight' || w === 'mitternacht') return { k: 'time', min: 0 };
  if (NOISE.has(w)) return undefined;
  return null;
}

/** The opening hours in `text` (stored form or free text), or null if not completely understood. */
export function parseHours(text: string | null | undefined): Week | null {
  if (!text || text.length > 400) return null;
  const toks = tokenize(text) ?? [];
  if (!toks.length) return null;
  const week: Week = ALL.map(() => []);
  let i = 0;
  let additive = false;
  let rules = 0;
  const at = (k: Tok['k'], j = i) => toks[j]?.k === k;
  const isDay = (j = i) => at('day', j) || at('ph', j);
  const isTime = (j = i) => at('time', j) || at('full', j);

  /** Weekdays like "Mo-Fr, So, PH" (holidays name no weekday). */
  function readDays(): number[] | null {
    const days: number[] = [];
    for (;;) {
      const tok = toks[i++];
      if (tok.k === 'day') {
        if (tok.single && at('dash') && toks[i + 1]?.k === 'day' && (toks[i + 1] as { single: boolean }).single) {
          const to = (toks[i + 1] as { days: number[] }).days[0];
          for (let d = tok.days[0]; ; d = (d + 1) % 7) {
            days.push(d);
            if (d === to) break;
          }
          i += 2;
        } else {
          days.push(...tok.days);
        }
      } else if (tok.k !== 'ph') {
        return null;
      }
      if (at('list') && isDay(i + 1)) i++;
      else return [...new Set(days)];
    }
  }

  /** Times like "11:30-14:30, 17:30-22:00". */
  function readTimes(): [number, number][] | null {
    const spans: [number, number][] = [];
    for (;;) {
      const tok = toks[i];
      if (tok?.k === 'full') {
        spans.push([0, DAY]);
        i++;
      } else if (tok?.k === 'time' && at('dash', i + 1) && at('time', i + 2)) {
        const end = toks[i + 2] as Extract<Tok, { k: 'time' }>;
        let a = tok.min;
        let b = end.min;
        if (!tok.ampm && end.ampm === 'pm' && a < 720 && a + 720 < b) a += 720; // "5-10pm"
        if (!end.ampm && tok.ampm && b <= a && b + 720 > a && b < 720) b += 720; // "11am-10"
        if (a >= DAY || b === a) return null;
        if (b < a) b += DAY;
        if (b - a > DAY) return null;
        spans.push([a, b]);
        i += 3;
      } else {
        return null;
      }
      if (at('list') && isTime(i + 1)) i++;
      else return spans;
    }
  }

  while (i < toks.length) {
    if (at('sep')) {
      i++;
      additive = false;
      continue;
    }
    if (at('list')) {
      i++;
      additive = true;
      continue;
    }
    if (at('colon')) {
      i++; // "Öffnungszeiten: …"
      continue;
    }
    if (at('always')) {
      ALL.forEach((d) => (week[d] = [[0, DAY]]));
      i++;
      rules++;
      continue;
    }
    let days: number[] | null = null;
    let times: [number, number][] | null = null;
    let off = false;
    if (at('off')) {
      i++;
      if (at('colon')) i++;
      if (!isDay()) return null;
      days = readDays();
      off = true;
    } else if (isDay()) {
      days = readDays();
      if (at('colon')) i++;
      if (at('off')) {
        off = true;
        i++;
      } else {
        times = readTimes();
        if (!times) return null;
      }
    } else if (isTime()) {
      times = readTimes();
      if (!times) return null;
      if (isDay()) {
        days = readDays();
        if (at('off')) return null;
      }
    } else {
      return null;
    }
    if (!days) {
      if (off) return null;
      days = ALL;
    }
    for (const d of days) {
      if (off) week[d] = [];
      else week[d] = additive ? [...week[d], ...times!] : [...times!];
    }
    rules++;
    additive = false;
  }
  if (!rules) return null;
  const tidy = week.map(mergeSpans);
  if (tidy.every((d) => !d.length) || tidy.some((d) => d.length > MAX_PER_DAY)) return null;
  return tidy;
}

function mergeSpans(spans: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** "09:30"; 1440 is "24:00", later times are the next day's ("02:00"). */
export const clockTime = (m: number) => (m === DAY ? '24:00' : `${pad(Math.floor((m % DAY) / 60))}:${pad(m % 60)}`);

const isAlways = (w: Week) => w.every((d) => d.length === 1 && d[0][0] === 0 && d[0][1] >= DAY);

/** Weekdays grouped by their times, in week order; closed days last. */
function groups(w: Week): { days: number[]; spans: [number, number][] }[] {
  const byKey = new Map<string, { days: number[]; spans: [number, number][] }>();
  w.forEach((spans, d) => {
    const key = JSON.stringify(spans);
    const g = byKey.get(key);
    if (g) g.days.push(d);
    else byKey.set(key, { days: [d], spans });
  });
  return [...byKey.values()].sort((a, b) => Number(!a.spans.length) - Number(!b.spans.length) || a.days[0] - b.days[0]);
}

/** "Mo-We,Fr" from [0, 1, 2, 4]: runs of three or more days as a range. */
function dayList(days: number[], names: string[], dash: string): string {
  const parts: string[] = [];
  for (let i = 0; i < days.length; ) {
    let j = i;
    while (j + 1 < days.length && days[j + 1] === days[j] + 1) j++;
    if (j - i >= 2) parts.push(`${names[days[i]]}${dash}${names[days[j]]}`);
    else for (let k = i; k <= j; k++) parts.push(names[days[k]]);
    i = j + 1;
  }
  return parts.join(',');
}

/** The stored form: "Tu-Su 11:30-22:00; Mo off", "24/7". */
export function formatHours(w: Week): string {
  if (isAlways(w)) return '24/7';
  return groups(w)
    .map((g) => `${dayList(g.days, OSM_DAYS, '-')} ${g.spans.length ? g.spans.map(([a, b]) => `${clockTime(a)}-${clockTime(b)}`).join(',') : 'off'}`)
    .join('; ');
}

/** For people (and parsed back the same): "Tue–Sun 11:30–22:00; Mon closed", "Di–So 11:30–22:00; Mo geschlossen". */
export function hoursText(w: Week, words: { days: string[]; closed: string; always: string }): string {
  if (isAlways(w)) return words.always;
  return groups(w)
    .map((g) => `${dayList(g.days, words.days, '–').replace(/,/g, ', ')} ${g.spans.length ? g.spans.map(([a, b]) => `${clockTime(a)}–${clockTime(b)}`).join(', ') : words.closed}`)
    .join('; ');
}

/** The stored form of free text, or null. */
export const normalizeHours = (text: string): string | null => {
  const w = parseHours(text);
  return w ? formatHours(w) : null;
};

export const sameHours = (a: Week | null, b: Week | null) => !!a && !!b && formatHours(a) === formatHours(b);

/* ---------- now ---------- */

export interface OpenState {
  open: boolean;
  /** Minutes until it closes (open) or opens (closed); null when that never happens (24/7). */
  inMin: number | null;
  /** Weekday (0 = Monday) and minute of that change, in the place's time. */
  at: { day: number; min: number } | null;
}

/** Open or closed at `now` (the place's weekday and minute), and when that changes. */
export function openState(w: Week, now: { day: number; min: number }): OpenState {
  const t = now.day * DAY + now.min;
  const spans: [number, number][] = [];
  w.forEach((day, d) => {
    for (const [a, b] of day) for (const shift of [-WEEK, 0, WEEK]) spans.push([d * DAY + a + shift, d * DAY + b + shift]);
  });
  const merged = mergeSpans(spans);
  const weekTime = (m: number) => {
    const x = ((m % WEEK) + WEEK) % WEEK;
    return { day: Math.floor(x / DAY), min: x % DAY };
  };
  const cur = merged.find(([a, b]) => a <= t && t < b);
  if (cur) return cur[1] - cur[0] > WEEK ? { open: true, inMin: null, at: null } : { open: true, inMin: cur[1] - t, at: weekTime(cur[1]) };
  const next = merged.find(([a]) => a > t);
  return next ? { open: false, inMin: next[0] - t, at: weekTime(next[0]) } : { open: false, inMin: null, at: null };
}

/** Open now? `timeZone`: the place's (the device's when not known). */
export const stateAt = (w: Week, timeZone: string | undefined, now: Date) => openState(w, placeClock(now, timeZone));

/** A place's hours: the stored form, else its text if that is completely understood (places added before). */
export function weekOf(openingHours: string | undefined, text: string | { de?: string; en?: string } | undefined): Week | null {
  const stored = parseHours(openingHours);
  if (stored) return stored;
  if (!text) return null;
  if (typeof text === 'string') return parseHours(text);
  return parseHours(text.en) ?? parseHours(text.de);
}

const WEEKDAYS: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const clocks = new Map<string, Intl.DateTimeFormat>();

/** Weekday (0 = Monday) and minute of the day at `date` in `timeZone` (the device's when not given or unknown). */
export function placeClock(date: Date, timeZone?: string): { day: number; min: number } {
  const key = timeZone ?? '';
  let f = clocks.get(key);
  if (!f) {
    const opts: Intl.DateTimeFormatOptions = { weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' };
    try {
      f = new Intl.DateTimeFormat('en-US', { ...opts, timeZone });
    } catch {
      f = new Intl.DateTimeFormat('en-US', opts);
    }
    clocks.set(key, f);
  }
  const parts = f.formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: WEEKDAYS[part('weekday')] ?? 0, min: (Number(part('hour')) % 24) * 60 + Number(part('minute')) };
}

/** Countries with one time zone. Elsewhere the device's zone is used. */
const ZONES: Record<string, string> = {
  AT: 'Europe/Vienna', DE: 'Europe/Berlin', CH: 'Europe/Zurich', LI: 'Europe/Vaduz', IT: 'Europe/Rome', FR: 'Europe/Paris',
  ES: 'Europe/Madrid', PT: 'Europe/Lisbon', GB: 'Europe/London', IE: 'Europe/Dublin', NL: 'Europe/Amsterdam', BE: 'Europe/Brussels',
  LU: 'Europe/Luxembourg', DK: 'Europe/Copenhagen', SE: 'Europe/Stockholm', NO: 'Europe/Oslo', FI: 'Europe/Helsinki',
  IS: 'Atlantic/Reykjavik', PL: 'Europe/Warsaw', CZ: 'Europe/Prague', SK: 'Europe/Bratislava', HU: 'Europe/Budapest',
  SI: 'Europe/Ljubljana', HR: 'Europe/Zagreb', BA: 'Europe/Sarajevo', RS: 'Europe/Belgrade', ME: 'Europe/Podgorica',
  MK: 'Europe/Skopje', AL: 'Europe/Tirane', GR: 'Europe/Athens', BG: 'Europe/Sofia', RO: 'Europe/Bucharest', MD: 'Europe/Chisinau',
  UA: 'Europe/Kyiv', EE: 'Europe/Tallinn', LV: 'Europe/Riga', LT: 'Europe/Vilnius', MT: 'Europe/Malta', CY: 'Asia/Nicosia',
  TR: 'Europe/Istanbul', GE: 'Asia/Tbilisi', AM: 'Asia/Yerevan', IL: 'Asia/Jerusalem', LB: 'Asia/Beirut', JO: 'Asia/Amman',
  EG: 'Africa/Cairo', MA: 'Africa/Casablanca', TN: 'Africa/Tunis', AE: 'Asia/Dubai', IN: 'Asia/Kolkata', LK: 'Asia/Colombo',
  NP: 'Asia/Kathmandu', TH: 'Asia/Bangkok', VN: 'Asia/Ho_Chi_Minh', KH: 'Asia/Phnom_Penh', LA: 'Asia/Vientiane', MY: 'Asia/Kuala_Lumpur',
  SG: 'Asia/Singapore', PH: 'Asia/Manila', CN: 'Asia/Shanghai', HK: 'Asia/Hong_Kong', TW: 'Asia/Taipei', KR: 'Asia/Seoul',
  JP: 'Asia/Tokyo', NZ: 'Pacific/Auckland', ZA: 'Africa/Johannesburg', KE: 'Africa/Nairobi', ET: 'Africa/Addis_Ababa',
  PE: 'America/Lima', CO: 'America/Bogota', CU: 'America/Havana', JM: 'America/Jamaica',
};

export const timeZoneOf = (country: string | undefined): string | undefined => (country ? ZONES[country.toUpperCase()] : undefined);
