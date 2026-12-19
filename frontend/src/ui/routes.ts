/** Hash routes (pure, no browser access: tested in logic.test.ts). */
export type Route =
  | { name: 'map' }
  | { name: 'list' }
  | { name: 'place'; id: string }
  | { name: 'add' }
  | { name: 'edit'; id: string }
  | { name: 'me' }
  | { name: 'admin' }
  | { name: 'signin'; token: string }
  | { name: 'review'; token: string };

const ID = /^[a-z0-9-]{1,80}$/;
/** Same shape the server issues: <rowId>.<secret>.<mac>. Anything else never reaches the server. */
const TOKEN = /^[a-z][0-9a-f]{15}\.[0-9a-f]{64}\.[A-Za-z0-9_-]{22}$/;

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (path === '/list') return { name: 'list' };
  if (path === '/me') return { name: 'me' };
  if (path === '/admin') return { name: 'admin' };
  if (path === '/add') return { name: 'add' };
  const link = /^\/(signin|review)(?:\/(.*))?$/.exec(path);
  if (link) {
    const token = TOKEN.test(link[2] ?? '') ? link[2] : '';
    return link[1] === 'signin' ? { name: 'signin', token } : { name: 'review', token };
  }
  const m = /^\/place\/([^/?]+)(\/edit)?$/.exec(path);
  if (m) {
    let id = '';
    try {
      id = decodeURIComponent(m[1]);
    } catch {
      /* malformed */
    }
    if (ID.test(id)) return m[2] ? { name: 'edit', id } : { name: 'place', id };
  }
  return { name: 'map' };
}
