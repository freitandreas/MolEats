import { ApiError, apiConfigured, callApi } from './api';

/**
 * Reports unexpected errors in the app to the admin's error log ('log.client'): the message, where in
 * the code (file:line), the screen and the app build. Nothing about the person or their data. At most
 * three different errors per page load; errors from browser extensions and failed server calls (the
 * server logs those itself) are left out.
 */
const MAX_REPORTS = 3;
const IGNORE = [/ResizeObserver loop/i, /^Script error\.?$/i, /Load failed/i, /Failed to fetch dynamically imported module/i];
const sent = new Set<string>();

export const buildId = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

const screen = () => /^#\/([a-zA-Z]+)/.exec(location.hash)?.[1] ?? 'home';

/** "assets/index-Ab12.js:1:2345" from a full URL; '' for code that isn't the app's. */
export function codePlace(file: string, line?: number, col?: number): string {
  if (!file) return '';
  let path: string;
  try {
    const u = new URL(file, location.href);
    if (u.origin !== location.origin) return '';
    path = u.pathname.replace(/^\/MolEats\//, '');
  } catch {
    return '';
  }
  return [path, line, col].filter((x) => x !== undefined && x !== 0).join(':');
}

/** The first stack line that points into the app ("assets/index-Ab12.js:1:2345"). */
export function stackPlace(stack: string | undefined): string {
  for (const m of (stack ?? '').matchAll(/(https?:\/\/[^\s)]+?):(\d+):(\d+)/g)) {
    const place = codePlace(m[1], Number(m[2]), Number(m[3]));
    if (place) return place;
  }
  return '';
}

export function reportError(message: string, where: string): void {
  if (import.meta.env.DEV || !apiConfigured() || sent.size >= MAX_REPORTS) return;
  const text = message.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!text || IGNORE.some((re) => re.test(text)) || sent.has(text + where)) return;
  sent.add(text + where);
  callApi('log.client', { message: text, where: where.slice(0, 120), route: screen(), build: buildId }).catch(() => {
    /* the report is best effort */
  });
}

export function initErrorReports(): void {
  window.addEventListener('error', (e) => {
    if (!e.message) return;
    const where = codePlace(e.filename, e.lineno, e.colno);
    if (e.filename && !where) return; // an extension or another site's script
    reportError(e.message, where || stackPlace((e.error as Error | undefined)?.stack));
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r: unknown = e.reason;
    if (r instanceof ApiError || !(r instanceof Error)) return;
    const where = stackPlace(r.stack);
    if (!where && r.stack) return; // not from the app's code
    reportError(`${r.name}: ${r.message}`, where);
  });
}
