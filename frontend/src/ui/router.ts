import { signal } from '@preact/signals';
import { parseHash, type Route } from './routes';

export type { Route };

export const route = signal<Route>(parseHash(location.hash));
window.addEventListener('hashchange', () => {
  route.value = parseHash(location.hash);
  hideSecretFromUrl();
});

/**
 * Links from emails carry a secret token. It stays only in memory: the address bar and the
 * browser history get the bare route at once (so it isn't shared, bookmarked or synced).
 */
function hideSecretFromUrl() {
  const r = route.value;
  if (r.name === 'signin' || r.name === 'review') history.replaceState(history.state, '', `#/${r.name}`);
}
hideSecretFromUrl();

export const hrefPlace = (id: string) => `#/place/${encodeURIComponent(id)}`;
export const hrefMenuImport = (id: string) => `${hrefPlace(id)}/menu`;
export const hrefPlaceImport = (id: string) => `${hrefPlace(id)}/import`;
export const hrefRecipe = (id: string, version?: number) => `#/recipe/${encodeURIComponent(id)}${version ? `/v/${version}` : ''}`;
export const hrefCooking = (id: string, servings?: number) => `#/recipe/${encodeURIComponent(id)}/cook${servings ? `/${servings}` : ''}`;
export const RECIPE_ROUTES = new Set(['recipes', 'recipe', 'cooking', 'recipeNew', 'recipeEdit', 'recipeVary', 'cook', 'plan', 'shopping', 'prices', 'receiptNew', 'shelfNew', 'receipt', 'product', 'chain', 'store']);
/** The recipe section's own pages (sub-tabs). */
export const KITCHEN_ROUTES = new Set(['recipes', 'cook', 'plan', 'shopping', 'prices']);
export const hrefDish = (placeId: string, key: string) => `${hrefPlace(placeId)}/dish/${encodeURIComponent(key)}`;

let navigatedInApp = false;

export function go(hash: string) {
  if (location.hash === hash) return;
  navigatedInApp = true;
  location.hash = hash;
}

/** Navigates without leaving the current screen in the history (e.g. after a sign-in link). */
export function replaceRoute(hash: string) {
  location.replace(hash);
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
