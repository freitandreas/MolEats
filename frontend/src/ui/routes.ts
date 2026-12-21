/** Hash routes (pure, no browser access: tested in logic.test.ts). */
export type Route =
  | { name: 'map' }
  | { name: 'list' }
  | { name: 'place'; id: string }
  | { name: 'add' }
  | { name: 'edit'; id: string }
  | { name: 'menu'; id: string }
  | { name: 'import'; id: string }
  | { name: 'dish'; id: string; key: string }
  | { name: 'recipes' }
  | { name: 'cook' }
  | { name: 'plan' }
  | { name: 'shopping' }
  | { name: 'prices' }
  | { name: 'receiptNew' }
  | { name: 'shelfNew' }
  | { name: 'receipt'; id: string }
  | { name: 'product'; id: string }
  | { name: 'chain'; id: string }
  | { name: 'store'; id: string }
  | { name: 'privacy' }
  | { name: 'notifications' }
  | { name: 'recipe'; id: string; version?: number }
  | { name: 'recipeNew' }
  | { name: 'recipeEdit'; id: string }
  | { name: 'recipeVary'; id: string }
  | { name: 'cooking'; id: string; servings?: number }
  | { name: 'me' }
  | { name: 'admin' }
  | { name: 'signin'; token: string }
  | { name: 'review'; token: string };

const ID = /^[a-z0-9-]{1,80}$/;
/** Dish keys (see backend Menus.js). */
const KEY = /^[a-z0-9-]{1,60}$/;
/** Receipts (the device's own, 16 hex) and products (backend Prices.js). */
const RECEIPT_ID = /^[0-9a-f]{16}$/;
const PRODUCT_ID = /^pd[0-9a-f]{16}-\d{1,3}$/;
/** Same shape the server issues: <rowId>.<secret>.<mac>. Anything else never reaches the server. */
const TOKEN = /^[a-z][0-9a-f]{15}\.[0-9a-f]{64}\.[A-Za-z0-9_-]{22}$/;

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (path === '/list') return { name: 'list' };
  if (path === '/me') return { name: 'me' };
  if (path === '/admin') return { name: 'admin' };
  if (path === '/add') return { name: 'add' };
  if (path === '/recipes') return { name: 'recipes' };
  if (path === '/recipes/cook') return { name: 'cook' };
  if (path === '/recipes/plan') return { name: 'plan' };
  if (path === '/recipes/shopping') return { name: 'shopping' };
  if (path === '/recipes/prices') return { name: 'prices' };
  if (path === '/prices/receipt') return { name: 'receiptNew' };
  if (path === '/prices/shelf') return { name: 'shelfNew' };
  const price = /^\/prices\/(receipt|product|chain|store)\/([^/?]+)$/.exec(path);
  if (price) {
    const id = decode(price[2]);
    if (price[1] === 'receipt') return RECEIPT_ID.test(id) ? { name: 'receipt', id } : { name: 'prices' };
    if (price[1] === 'chain') return /^[a-z0-9-]{1,40}$/.test(id) ? { name: 'chain', id } : { name: 'prices' };
    if (price[1] === 'store') return /^st[0-9a-f]{16}$/.test(id) ? { name: 'store', id } : { name: 'prices' };
    return PRODUCT_ID.test(id) ? { name: 'product', id } : { name: 'prices' };
  }
  if (path === '/privacy') return { name: 'privacy' };
  if (path === '/notifications') return { name: 'notifications' };
  if (path === '/recipe/new') return { name: 'recipeNew' };
  const rec = /^\/recipe\/([^/?]+)(?:\/(edit|vary)|\/v\/(\d{1,5})|\/(cook)(?:\/(\d{1,3}))?)?$/.exec(path);
  if (rec) {
    const id = decode(rec[1]);
    if (ID.test(id)) {
      if (rec[4]) return rec[5] ? { name: 'cooking', id, servings: Number(rec[5]) } : { name: 'cooking', id };
      if (rec[2] === 'edit') return { name: 'recipeEdit', id };
      if (rec[2] === 'vary') return { name: 'recipeVary', id };
      return rec[3] ? { name: 'recipe', id, version: Number(rec[3]) } : { name: 'recipe', id };
    }
    return { name: 'recipes' };
  }
  const link = /^\/(signin|review)(?:\/(.*))?$/.exec(path);
  if (link) {
    const token = TOKEN.test(link[2] ?? '') ? link[2] : '';
    return link[1] === 'signin' ? { name: 'signin', token } : { name: 'review', token };
  }
  const m = /^\/place\/([^/?]+)(?:\/(edit|menu|import)|\/dish\/([^/?]+))?$/.exec(path);
  if (m) {
    const id = decode(m[1]);
    if (ID.test(id)) {
      if (m[2] === 'edit') return { name: 'edit', id };
      if (m[2] === 'menu') return { name: 'menu', id };
      if (m[2] === 'import') return { name: 'import', id };
      if (m[3] === undefined) return { name: 'place', id };
      const key = decode(m[3]);
      return KEY.test(key) ? { name: 'dish', id, key } : { name: 'place', id };
    }
  }
  return { name: 'map' };
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return ''; // malformed
  }
}
