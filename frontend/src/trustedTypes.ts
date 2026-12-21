/**
 * Trusted Types (the CSP asks for them in production builds). Imported first by main.tsx, before
 * anything could use such a sink.
 *
 * - Script URLs (the service worker): only from this site.
 * - Script strings: never.
 * - HTML strings: the app itself never writes HTML (all text goes in via textContent); only Leaflet
 *   does, for its own controls and the map attribution. Those pass a narrow grammar: a few tags,
 *   no event handlers or styles, links only to https. Anything else throws, and nothing is written.
 */
type Policy = { createScriptURL?: (url: string) => string; createHTML?: (html: string) => string };
type TrustedTypes = { createPolicy: (name: string, rules: Policy) => unknown };

const TAGS = new Set(['a', 'span', 'svg', 'path', 'b', 'strong']);
const TAG = /<\/?([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"<>]*")*)\s*\/?>/g;
const ATTR = /([a-zA-Z:-]+)="([^"]*)"/g;

/** Returns `html` when it only uses the allowed markup; throws otherwise. */
export function checkHtml(html: string): string {
  const text = html.replace(TAG, (_m, name: string, attrs: string) => {
    if (!TAGS.has(name.toLowerCase())) throw new TypeError(`Blocked HTML tag <${name}>`);
    for (const [, raw, value] of attrs.matchAll(ATTR)) {
      const attr = raw.toLowerCase();
      if (attr.startsWith('on') || attr === 'style' || attr === 'srcdoc' || attr === 'formaction') throw new TypeError(`Blocked HTML attribute ${attr}`);
      if ((attr === 'href' || attr.endsWith(':href') || attr === 'src') && !value.startsWith('https://')) throw new TypeError('Blocked link');
    }
    return '';
  });
  if (/[<>]/.test(text)) throw new TypeError('Blocked HTML');
  return html;
}

const tt = typeof window === 'undefined' ? undefined : (window as Window & { trustedTypes?: TrustedTypes }).trustedTypes;
if (tt?.createPolicy) {
  try {
    tt.createPolicy('default', {
      createScriptURL: (url) => {
        const u = new URL(url, location.href);
        if (u.origin !== location.origin) throw new TypeError(`Blocked script URL ${u.origin}`);
        return u.href;
      },
      createHTML: checkHtml,
    });
  } catch {
    /* already created (hot reload) */
  }
}
