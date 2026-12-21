// Phase 4 checks: menu import, dish keys, price level, re-import with carried-over ratings, dish targets.
import { createGas, assert } from './gas-mock.mjs';
import { randomUUID } from 'node:crypto';

const g = createGas();
const { tabs, props, drive, mails, post, run, stats } = g;
run('ensureAdminUser_(); importSeedPlaces_();');
const call = (action, args = {}, token) => post({ action, args, token });
const cid = () => randomUUID().replace(/-/g, '');
const rev = () => Number(props.get('REV'));
const codeIn = (mail) => /\n(\d{3}) (\d{3})\n/.exec(mail.body)?.slice(1).join('');
const linkIn = (mail, kind) => new RegExp(`#/${kind}/([A-Za-z0-9._-]+)`).exec(mail.body)?.[1];
const delta = (since, token) => call('sync', { since, epoch: 'ep1' }, token).data;
function jpeg(w, h, pad = 120) {
  const b = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  b.push(0xff, 0xfe, (pad + 2) >> 8, (pad + 2) & 0xff, ...new Array(pad).fill(0x20));
  b.push(0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9);
  return Buffer.from(b).toString('base64');
}

// Sessions: admin + two members.
function session(email) {
  call('auth.request', { email });
  return call('auth.verifyCode', { email, code: codeIn(mails[mails.length - 1]) }).data.token;
}
function member(email, name) {
  call('auth.join', { email, name });
  call('review.decide', { token: linkIn(mails[mails.length - 1], 'review'), decision: 'approve' });
  return call('auth.verifyCode', { email, code: codeIn(mails[mails.length - 1]) }).data.token;
}
const admin = session('admin@example.com');
const ann = member('ann@example.com', 'Ann');
const bob = member('bob@example.com', 'Bob');
const PLACE = 'tofu-und-chili';

const dish = (nameOrig, price, course = 'main', extra = {}) => ({ nameOrig, price, course, ...extra });
const menu1 = [
  dish('Mapo Tofu', 13.9, 'main', { name: { de: 'Mapo-Tofu', en: 'Mapo tofu' }, description: { de: 'Scharf', en: 'Spicy' }, section: { orig: 'Hauptspeisen', de: 'Hauptspeisen', en: 'Mains' }, diet: { vegan: 'on_request', vegetarian: 'yes', gluten_free: 'unknown' }, ingredients: [{ de: 'Tofu', en: 'Tofu', wiki: 'Tofu' }, { de: 'Sichuanpfeffer', en: 'Sichuan pepper', wiki: 'Sichuan_pepper' }], conceptKey: 'Mapo tofu', image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Mapo.jpg/330px-Mapo.jpg' }),
  dish('Gong Bao', 14.5, 'main', { image: 'https://evil.example/x.jpg' }),
  dish('Gong Bao', 15.5), // same name twice → second key gets -2
  dish('ผัดไทย', 12.0, 'main', { name: { en: 'Pad thai' } }), // non-Latin original name → key from the English name
  dish('麻婆', 11, 'main'), // no Latin name at all → "dish"
  dish('Frühlingsrolle', 4.5, 'starter'),
  dish('Jasmintee', 3.2, 'drink'),
];
const base = { placeId: PLACE, menu: { method: 'photo', currency: 'eur', menuDate: '2026-11', sources: [{ note: 'Menu photos', date: '2026-11-30' }, { url: 'javascript:x' }] } };

// ---------- validation and permissions
assert(call('menu.import', { ...base, clientId: cid(), dishes: menu1 }).error.code === 'unauthorized', 'import needs a session');
const bad = (patch, msg) => assert(call('menu.import', { ...base, clientId: cid(), dishes: menu1, ...patch }, ann).error?.code === 'invalid_input', msg);
bad({ menu: { ...base.menu, currency: 'euro' } }, 'currency must be a code');
bad({ menu: { ...base.menu, method: 'magic' } }, 'unknown method refused');
bad({ dishes: [] }, 'empty menu refused');
bad({ dishes: new Array(301).fill(dish('X', 1)) }, 'more than 300 dishes refused');
bad({ dishes: [dish('', 1)] }, 'dish without name refused');
bad({ dishes: [dish('X', -1)] }, 'negative price refused');
bad({ dishes: [dish('X', 1, 'main', { diet: { keto: 'yes' } })] }, 'unknown diet refused');
bad({ dishes: [dish('X', 1, 'main', { diet: { vegan: 'maybe' } })] }, 'unknown diet flag refused');
bad({ dishes: [dish('X'.repeat(121), 1)] }, 'overlong name refused');
assert(call('menu.import', { ...base, placeId: 'nope', clientId: cid(), dishes: menu1 }, ann).error.code === 'not_found', 'unknown place');

// ---------- first import
const rev0 = rev();
const c1 = cid();
let r = call('menu.import', { ...base, clientId: c1, dishes: menu1 }, ann);
assert(r.ok && r.data.rev === rev0 + 1 && r.data.id === 'm' + c1.slice(0, 16), 'menu imported in one revision');
const d1 = r.data.tables.Dishes;
assert(d1.map((d) => d.key).join() === 'mapo-tofu,gong-bao,gong-bao-2,pad-thai,dish,fruhlingsrolle,jasmintee', `dish keys: ${d1.map((d) => d.key).join()}`);
const mapo = d1[0];
assert(mapo.diet.vegan === 'on_request' && !('gluten_free' in mapo.diet) && mapo.ingredients[1].wiki === 'Sichuan pepper' && mapo.section.en === 'Mains' && mapo.conceptKey === 'Mapo tofu', 'dish fields cleaned (unknown flags dropped, wiki titles normalised)');
assert(mapo.image.startsWith('https://upload.wikimedia.org/') && !('image' in d1[1]), 'Wikipedia dish picture kept, other hosts dropped');
const m1 = r.data.tables.Menus[0];
assert(m1.currency === 'EUR' && m1.menuDate === '2026-11' && m1.sources.length === 1 && m1.sources[0].note === 'Menu photos', 'menu row (currency upper-cased, bad source dropped)');
const p1 = r.data.tables.Places[0];
assert(p1.currentMenuId === m1.id && p1.priceLevel === 2 && p1.priceSource === 'menu' && p1.priceUpdatedAt.startsWith('2026-11'), `price level from median main price (${p1.priceLevel})`);
assert(r.data.tables.History.some((h) => h.field === 'menu' && h.newValue.dishes === 7), 'menu import logged in History');
r = call('menu.import', { ...base, clientId: c1, dishes: menu1 }, ann);
assert(r.ok && rev() === rev0 + 1, 'retried import: no second menu, no new revision');

// ---------- dish targets
const ref = `${PLACE}.mapo-tofu`;
r = call('rating.set', { targetType: 'dish', targetId: ref, overall: 5, clientId: cid() }, bob);
assert(r.ok && r.data.tables.Ratings[0].targetId === ref, 'members rate a dish by its reference');
assert(call('rating.set', { targetType: 'dish', targetId: ref, overall: 5, details: { food: 4 }, clientId: cid() }, bob).error.code === 'invalid_input', 'no detail scores on dishes');
assert(call('rating.set', { targetType: 'dish', targetId: ref, overall: 4, diets: { vegan: 4 }, clientId: cid() }, bob).error.code === 'invalid_input', 'no diet scores on dishes');
assert(call('rating.set', { targetType: 'dish', targetId: `${PLACE}.nope`, overall: 4, clientId: cid() }, bob).error.code === 'not_found', 'unknown dish');
assert(call('rating.set', { targetType: 'dish', targetId: '../x', overall: 4, clientId: cid() }, bob).error.code === 'not_found', 'malformed dish reference');
r = call('comment.create', { targetType: 'dish', targetId: ref, text: 'So good', clientId: cid() }, bob);
assert(r.ok && r.data.tables.Comments[0].targetType === 'dish', 'comment on a dish');
r = call('photo.add', { targetType: 'dish', targetId: ref, image: jpeg(800, 600), clientId: cid() }, bob);
assert(r.ok && r.data.tables.Photos[0].targetId === ref, 'photo of a dish');

// ---------- second import: old dishes hidden, refs carry over
const menu2 = [dish('Mapo Tofu', 15.9), dish('Dan Dan Mian', 13.5), dish('Wonton', 9.5), dish('Bier', 4.2, 'drink')];
r = call('menu.import', { ...base, menu: { method: 'web', currency: 'EUR', sources: [{ url: 'https://tofuundchili.at/menu', date: '2026-12-01' }] }, clientId: cid(), dishes: menu2 }, bob);
assert(r.ok, 'another member updates the menu');
const tomb = r.data.tables.Dishes.filter((d) => d.deleted);
assert(tomb.length === 7 && tomb.every((t) => Object.keys(t).sort().join() === 'deleted,id,rev'), 'previous dishes hidden (tombstones only)');
const live = call('sync', { since: 0 }).data.tables.Dishes;
assert(live.length === 4 && live.every((d) => d.menuId === r.data.id), 'sync carries only the current menu');
r = call('rating.set', { targetType: 'dish', targetId: ref, overall: 3, clientId: cid() }, bob);
assert(r.ok && r.data.tables.Ratings[0].overall === 3 && r.data.tables.Ratings.length === 1, 'the earlier dish rating is found and updated (same dish key)');
assert(call('rating.set', { targetType: 'dish', targetId: `${PLACE}.gong-bao`, overall: 4, clientId: cid() }, bob).error.code === 'not_found', 'dishes no longer on the menu can’t be rated');
const sheetDishes = tabs.Dishes.length - 1;
assert(sheetDishes === 11, `old version kept in the sheet (${sheetDishes} rows)`);

// ---------- price changes between menu versions
const byKey = (rows) => Object.fromEntries(rows.filter((d) => !d.deleted).map((d) => [d.key, d]));
let v2 = byKey(live);
assert(v2['mapo-tofu'].prevPrice === 13.9 && v2['mapo-tofu'].prevAt === '2026-11', `dearer dish keeps the old price and its month (${JSON.stringify([v2['mapo-tofu'].prevPrice, v2['mapo-tofu'].prevAt])})`);
assert(!('prevPrice' in v2['dan-dan-mian']), 'a new dish has no old price');
r = call('menu.import', { ...base, menu: { method: 'web', currency: 'EUR', menuDate: '2026-12' }, clientId: cid(), dishes: [dish('Mapo Tofu', 15.9), dish('Dan Dan Mian', 12.5), dish('Wonton', 9.5, 'main', { prevPrice: 1, prevAt: '1999-01' })] }, bob);
let v3 = byKey(r.data.tables.Dishes);
assert(v3['mapo-tofu'].prevPrice === 13.9 && v3['mapo-tofu'].prevAt === '2026-11', 'unchanged price: the last change is carried over');
assert(v3['dan-dan-mian'].prevPrice === 13.5 && /^\d{4}-\d{2}$/.test(v3['dan-dan-mian'].prevAt), `cheaper dish: old price and the month of the menu it replaces (${v3['dan-dan-mian'].prevAt})`);
assert(!('prevPrice' in v3.wonton) && !('prevAt' in v3.wonton), 'members cannot set old prices');
r = call('menu.import', { ...base, menu: { method: 'web', currency: 'CHF' }, clientId: cid(), dishes: [dish('Mapo Tofu', 19.9)] }, bob);
assert(!('prevPrice' in byKey(r.data.tables.Dishes)['mapo-tofu']), 'no comparison across currencies');
r = call('menu.import', { ...base, menu: { method: 'web', currency: 'EUR' }, clientId: cid(), dishes: menu2 }, bob);
assert(r.ok, 'menu restored for the next checks');

// ---------- non-euro: price level from the LLM estimate
const tokyo = call('place.create', { clientId: cid(), place: { name: 'Ramen Ya', lat: 35.68, lng: 139.76, country: 'JP', city: 'Tokyo' } }, ann).data.id;
r = call('menu.import', { placeId: tokyo, menu: { method: 'web', currency: 'JPY', priceLevel: 1 }, clientId: cid(), dishes: [dish('Shoyu Ramen', 980), dish('Gyoza', 450, 'side'), dish('Chashu Don', 1200)] }, ann);
assert(r.ok && r.data.tables.Places[0].priceLevel === 1, 'yen menu uses the estimated level, not euro thresholds');

// ---------- rate limit
let limited = false;
for (let i = 0; i < 25 && !limited; i++) limited = call('menu.import', { ...base, clientId: cid(), dishes: [dish('X', 1)] }, ann).error?.code === 'rate_limited';
assert(limited, 'menu imports are rate-limited per member');

// ---------- consistency
const canon = (tables) => JSON.stringify(Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.map((r) => Object.fromEntries(Object.entries(r).sort())).sort((a, b) => a.id.localeCompare(b.id))])));
const patched = canon(call('sync', { since: 0 }).data.tables);
g.cache.clear();
assert(patched === canon(call('sync', { since: 0 }).data.tables), 'cached snapshot equals a fresh rebuild after imports');
console.log('\nAll menu checks passed.');
