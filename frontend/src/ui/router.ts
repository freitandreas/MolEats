import { signal } from '@preact/signals';

export type Route = { name: 'map' } | { name: 'list' } | { name: 'place'; id: string };

const ID = /^[a-z0-9-]{1,80}$/;

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (path === '/list') return { name: 'list' };
  const m = /^\/place\/([^/?]+)$/.exec(path);
  if (m) {
    let id = '';
    try {
      id = decodeURIComponent(m[1]);
    } catch {
      /* malformed */
    }
    if (ID.test(id)) return { name: 'place', id };
  }
  return { name: 'map' };
}

export const route = signal<Route>(parseHash(location.hash));
window.addEventListener('hashchange', () => {
  route.value = parseHash(location.hash);
});

export const hrefPlace = (id: string) => `#/place/${encodeURIComponent(id)}`;

let navigatedInApp = false;

export function go(hash: string) {
  if (location.hash === hash) return;
  navigatedInApp = true;
  location.hash = hash;
}

/** Back to where the user came from inside the app; a page opened from a shared link goes to the fallback. */
export function back(fallback = '#/list') {
  if (navigatedInApp) history.back();
  else go(fallback);
}

const desktopQuery = window.matchMedia('(min-width: 900px)');
export const isDesktop = signal(desktopQuery.matches);
desktopQuery.addEventListener('change', (e) => {
  isDesktop.value = e.matches;
});
