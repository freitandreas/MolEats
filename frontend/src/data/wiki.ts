/**
 * Wikipedia lookups for dishes and ingredients, straight from the browser (no GAS round trip).
 * Anonymous CORS requests (origin=*), no cookies, no referrer; answers are cached in memory and,
 * through maxage, by the browser for a day. Pictures are free-licensed page images only.
 */
import type { Lang } from '../types';

const TIMEOUT_MS = 10_000;
const MAX_EXTRACT = 700;

export interface WikiPage {
  /** Canonical English title (after redirects). */
  title: string;
  thumb?: string;
}

export interface WikiSummary {
  title: string;
  url: string;
  extract: string;
  image?: string;
  lang: Lang;
}

interface ApiPage {
  title: string;
  missing?: boolean;
  invalid?: boolean;
  thumbnail?: { source: string };
  pageprops?: { disambiguation?: string };
  extract?: string;
  fullurl?: string;
  langlinks?: { lang: string; title: string }[];
}
interface ApiAnswer {
  query?: {
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
    pages?: ApiPage[];
  };
}

/** Only Wikipedia links and Wikimedia pictures are passed on, whatever an answer contains. */
const articleUrl = (u?: string) => (u && /^https:\/\/(en|de)\.wikipedia\.org\/wiki\//.test(u) ? u : undefined);
const imageUrl = (u?: string) => (u && u.startsWith('https://upload.wikimedia.org/') ? u : undefined);

async function query(lang: Lang, params: Record<string, string>): Promise<ApiAnswer> {
  const url = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  const all = { action: 'query', format: 'json', formatversion: '2', origin: '*', redirects: '1', maxage: '86400', smaxage: '86400', ...params };
  for (const [k, v] of Object.entries(all)) url.searchParams.set(k, v);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`wikipedia ${res.status}`);
    return (await res.json()) as ApiAnswer;
  } finally {
    clearTimeout(timer);
  }
}

/** Follows the normalisation and redirect steps of an answer from a requested title to its page. */
function resolver(a: ApiAnswer) {
  const q = a.query ?? {};
  const norm = new Map((q.normalized ?? []).map((n) => [n.from, n.to]));
  const redir = new Map((q.redirects ?? []).map((r) => [r.from, r.to]));
  const pages = new Map((q.pages ?? []).map((p) => [p.title, p]));
  return (asked: string): ApiPage | undefined => {
    let title = norm.get(asked) ?? asked;
    title = redir.get(title) ?? title;
    return pages.get(title);
  };
}

const pageCache = new Map<string, WikiPage | null>();
const pageKey = (title: string, px: number) => `${px}|${title}`;

/**
 * Checks English Wikipedia titles. Each maps to its canonical page with a small picture, or to null
 * when there is no such article (or only a disambiguation page). Titles that could not be checked
 * (offline) are left out of the result.
 */
export async function checkTitles(titles: string[], px = 120): Promise<Map<string, WikiPage | null>> {
  const out = new Map<string, WikiPage | null>();
  const todo: string[] = [];
  for (const title of new Set(titles.filter(Boolean))) {
    const hit = pageCache.get(pageKey(title, px));
    if (hit !== undefined) out.set(title, hit);
    else todo.push(title);
  }
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    let answer: ApiAnswer;
    try {
      answer = await query('en', {
        prop: 'pageimages|pageprops',
        piprop: 'thumbnail',
        pithumbsize: String(px),
        pilimit: '50',
        ppprop: 'disambiguation',
        titles: batch.join('|'),
      });
    } catch {
      continue;
    }
    const find = resolver(answer);
    for (const title of batch) {
      const p = find(title);
      const page: WikiPage | null =
        !p || p.missing || p.invalid || p.pageprops?.disambiguation !== undefined ? null : { title: p.title, thumb: imageUrl(p.thumbnail?.source) };
      pageCache.set(pageKey(title, px), page);
      out.set(title, page);
    }
  }
  return out;
}

const summaryCache = new Map<string, Promise<WikiSummary | null>>();

/** Intro and picture of an English article; the German article's intro when the UI is in German and one exists. */
export function wikiSummary(enTitle: string, lang: Lang): Promise<WikiSummary | null> {
  const key = `${lang}|${enTitle}`;
  let hit = summaryCache.get(key);
  if (!hit) {
    hit = loadSummary(enTitle, lang).catch(() => {
      summaryCache.delete(key); // try again next time
      return null;
    });
    summaryCache.set(key, hit);
  }
  return hit;
}

async function loadSummary(enTitle: string, lang: Lang): Promise<WikiSummary | null> {
  const en = resolver(
    await query('en', {
      prop: 'extracts|pageimages|pageprops|info|langlinks',
      exintro: '1',
      explaintext: '1',
      piprop: 'thumbnail',
      pithumbsize: '800',
      ppprop: 'disambiguation',
      inprop: 'url',
      lllang: 'de',
      titles: enTitle,
    }),
  )(enTitle);
  if (!en || en.missing || en.invalid || en.pageprops?.disambiguation !== undefined) return null;
  const image = imageUrl(en.thumbnail?.source);
  const deTitle = en.langlinks?.[0]?.title;
  if (lang === 'de' && deTitle) {
    try {
      const de = resolver(await query('de', { prop: 'extracts|info', exintro: '1', explaintext: '1', inprop: 'url', titles: deTitle }))(deTitle);
      const url = articleUrl(de?.fullurl);
      if (de?.extract && url) return { title: de.title, url, extract: shorten(de.extract), image, lang: 'de' };
    } catch {
      /* fall back to English */
    }
  }
  const url = articleUrl(en.fullurl);
  if (!en.extract || !url) return null;
  return { title: en.title, url, extract: shorten(en.extract), image, lang: 'en' };
}

/** The first paragraph, cut at a sentence end if it is long. */
function shorten(text: string): string {
  const first = text.trim().split(/\n+/)[0] ?? '';
  if (first.length <= MAX_EXTRACT) return first;
  const cut = first.slice(0, MAX_EXTRACT);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('。'));
  return end > 200 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')} …`;
}

/** Link to an English article (for ingredients without a looked-up summary). */
export const wikiUrl = (enTitle: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(enTitle.replace(/ /g, '_'))}`;
