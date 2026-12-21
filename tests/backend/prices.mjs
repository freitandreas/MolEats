// Phase 7 checks: grocery prices (members only, own revision counter and snapshot), receipts with new and
// known stores and products, receipt texts as product aliases, unit prices, offers, retries, limits,
// deleting one's own prices, and that the author never leaves the server.
import { createGas, assert } from './gas-mock.mjs';

const g = createGas();
const { tabs, props, mails, post, run } = g;
run('ensureAdminUser_(); importSeedPlaces_();');
const call = (action, args = {}, token) => post({ action, args, token });
const codeIn = (mail) => /\n(\d{3}) (\d{3})\n/.exec(mail.body)?.slice(1).join('');
const linkIn = (mail, kind) => new RegExp(`#/${kind}/([A-Za-z0-9._-]+)`).exec(mail.body)?.[1];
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
const day = (offset = 0) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
let n = 0;
const cid = () => (++n).toString(16).padStart(16, 'a');
const STORE = { chain: 'BILLA', branch: 'BILLA Neubau', address: 'Neubaugasse 1', postcode: '1070', city: 'Wien', country: 'AT', currency: 'EUR' };
const TOFU = { name: { de: 'Tofu natur', en: 'Tofu, plain' }, brand: 'Ja! Natürlich', size: 250, unit: 'g', food: 'u172475', aisle: 'legumes' };
const receipt = (extra = {}) => ({
  clientId: cid(),
  source: 'receipt',
  date: day(-1),
  store: STORE,
  items: [
    { product: TOFU, text: 'BIO TOFU NATUR 250G', price: 2.29, qty: 2 },
    { product: { name: { de: 'Bananen', en: 'Bananas' }, loose: true, food: 'u173944', aisle: 'fruit' }, text: 'BANANEN', price: 1.99, qty: 0.834 },
    { product: { name: { de: 'Eier Freiland', en: 'Free-range eggs' }, brand: 'Clever', size: 10, unit: 'piece', aisle: 'dairy' }, text: 'CL EIER FREIL 10ST', price: 2.99, regular: 3.49 },
    { product: { name: { de: 'Spülmittel', en: 'Washing-up liquid' }, aisle: 'household' }, price: 1.49 },
  ],
  ...extra,
});

// ---------- members only, own scope
assert(call('prices.sync', { since: 0 }).error.code === 'unauthorized', 'prices need a signed-in member');
// a sheet from before this update has none of the price tabs, and setup() is not run again
const PRICE_TABS = ['Stores', 'Products', 'Prices'];
for (const t of PRICE_TABS) delete tabs[t];
let r = call('prices.sync', { since: 0 }, ann);
assert(r.ok, `the first price sync works without the tabs (${JSON.stringify(r.error)})`);
assert(r.data.reset && PRICE_TABS.every((t) => Array.isArray(r.data.tables[t]) && !r.data.tables[t].length), 'empty price tables at first');
assert(PRICE_TABS.every((t) => tabs[t] && tabs[t][0].includes('id') && tabs[t][0].includes('createdBy')), 'the missing tabs were created with their columns');
assert(tabs.Prices[0].includes('unitPrice') && tabs.Stores[0].includes('chain'), 'with every column of the schema');
const main = call('sync', { since: 0 }).data;
assert(!main.tables.Prices && !main.tables.Products && !main.tables.Stores, 'the public sync carries no price tables');

// ---------- validation
const bad = (args, why) => assert(call('price.submit', { ...receipt(), ...args }, ann).error?.code === 'invalid_input', why);
bad({ source: 'shop' }, 'unknown source refused');
bad({ date: day(3) }, 'a day in the future refused');
bad({ date: day(-500) }, 'a day older than 400 days refused');
bad({ date: '2026-02-30' }, 'an impossible day refused');
bad({ store: { ...STORE, city: '' } }, 'store without city refused');
bad({ store: { ...STORE, country: 'Austria' } }, 'country must be an ISO code');
bad({ store: { ...STORE, currency: '€' } }, 'currency must be an ISO code');
bad({ store: { id: 'billa' } }, 'malformed store id refused');
bad({ items: [] }, 'a receipt needs lines');
bad({ items: Array.from({ length: 101 }, () => ({ product: TOFU, price: 1 })) }, 'at most 100 lines');
bad({ items: [{ product: TOFU, price: 0 }] }, 'price must be positive');
bad({ items: [{ product: TOFU, price: '2,29' }] }, 'price must be a number');
bad({ items: [{ product: { ...TOFU, unit: 'kg' }, price: 1 }] }, 'unknown pack unit refused');
bad({ items: [{ product: { ...TOFU, food: '../x' }, price: 1 }] }, 'unknown food refused');
bad({ items: [{ product: { ...TOFU, aisle: 'garden' }, price: 1 }] }, 'unknown aisle refused');
bad({ items: [{ product: { ...TOFU, name: {} }, price: 1 }] }, 'product needs a name');
bad({ items: [{ product: { id: 'tofu' }, price: 1 }] }, 'malformed product id refused');
bad({ items: [{ product: TOFU, price: 1, qty: 0 }] }, 'quantity must be positive');
bad({ items: [{ product: TOFU, price: 1, text: 'x'.repeat(61) }] }, 'receipt text at most 60 characters');
assert(call('price.submit', receipt({ store: { id: 'st' + 'f'.repeat(16) } }), ann).error.code === 'not_found', 'unknown store → not found');
assert(call('price.submit', receipt(), '').error.code === 'unauthorized', 'submitting needs a session');
assert(!tabs.Prices || tabs.Prices.length <= 1, 'nothing written by refused requests');

// ---------- a receipt
const first = receipt();
const prevRev = props.get('REV');
r = call('price.submit', first, ann);
assert(r.ok && r.data.ids.length === 4 && r.data.ids[0] === `q${first.clientId}-0`, 'price ids derived from the request id');
assert(props.get('REV') === prevRev && Number(props.get('PREV')) === 1, 'the price counter moved, the public one did not');
assert(r.data.storeId === `st${first.clientId}` && r.data.products.length === 4, 'store and products returned');
const rows = r.data.tables.Prices;
const byId = Object.fromEntries(rows.map((x) => [x.id, x]));
const p = (i) => byId[`q${first.clientId}-${i}`];
assert(p(0).unitPrice === 9.16 && p(0).per === 'kg' && p(0).qty === 2 && p(0).currency === 'EUR', 'pack price → price per kg (2.29 / 250 g)');
assert(p(1).unitPrice === 1.99 && p(1).per === 'kg' && p(1).qty === 0.834, 'sold by weight: price per kg, quantity in kg');
assert(p(2).unitPrice === 0.299 && p(2).per === 'piece' && p(2).regular === 3.49, 'pieces: price per piece; the regular price of an offer');
assert(p(3).per === 'pack' && p(3).unitPrice === 1.49, 'no size: price per pack');
assert(rows.every((x) => !('createdBy' in x) && !('createdAt' in x) && !('updatedBy' in x)), 'no author in the answer');
assert(p(0).date === day(-1) && p(0).source === 'receipt', 'day and source stored');
const products = r.data.tables.Products;
const tofu = products.find((x) => x.name.en === 'Tofu, plain');
assert(tofu.brand === 'Ja! Natürlich' && tofu.size === 250 && tofu.unit === 'g' && tofu.food === 'u172475' && tofu.aisle === 'legumes', 'product fields stored');
assert(tofu.aliases.length === 1 && tofu.aliases[0].c === 'billa' && tofu.aliases[0].t === 'bio tofu natur 250g', 'receipt text kept as alias for the chain');
assert(products.find((x) => x.name.en === 'Washing-up liquid').aliases.length === 0, 'no alias without a receipt text');
const prRow = tabs.Prices.find((x) => x[0] === p(0).id);
const annId = tabs.Users.find((u) => u.includes('ann@example.com'))[0];
assert(prRow[tabs.Prices[0].indexOf('createdBy')] === annId, 'the author is in the sheet (private column)');

// ---------- what other members see
r = call('prices.sync', { since: 0 }, bob);
assert(r.data.tables.Prices.length === 4 && r.data.tables.Stores.length === 1 && r.data.tables.Products.length === 4, 'another member gets the prices');
assert(r.data.tables.Prices.every((x) => !x.createdBy && !x.createdAt) && r.data.tables.Stores.every((x) => !x.createdBy), 'without names or times');
const rev1 = r.data.rev;
assert(call('prices.sync', { since: rev1, epoch: r.data.epoch }, bob).data.upToDate, 'nothing new → up to date');

// ---------- retries and duplicates
r = call('price.submit', first, ann);
assert(r.ok && r.data.ids.length === 4 && tabs.Prices.length === 5, 'a retried receipt writes nothing twice');
assert(call('price.submit', first, bob).error.code === 'invalid_input', 'someone else’s request id refused');

// ---------- the same store and product again
const second = receipt({
  date: day(0),
  store: { ...STORE, chain: 'Billa', city: 'WIEN', address: 'Neubaugasse 1' },
  items: [
    { product: { ...TOFU, name: { de: 'Tofu natur', en: 'Plain tofu' } }, text: 'JA NAT TOFU 250G', price: 2.49 },
    { product: { id: tofu.id }, text: 'BIO TOFU NATUR 250G', price: 2.49 },
  ],
});
r = call('price.submit', second, bob);
assert(r.ok && r.data.storeId === `st${first.clientId}` && !r.data.tables.Stores.length, 'same chain, address and city → the known store');
assert(r.data.products[0] === tofu.id && r.data.products[1] === tofu.id, 'same brand, size and German name → the known product');
const tofu2 = r.data.tables.Products.find((x) => x.id === tofu.id);
assert(tofu2.aliases.length === 2 && tofu2.aliases[1].t === 'ja nat tofu 250g', 'new receipt text added to the product, known one not repeated');
assert(tabs.Products.length === 5, 'no new product rows');
r = call('prices.sync', { since: rev1, epoch: call('prices.sync', { since: 0 }, bob).data.epoch }, bob);
assert(!r.data.reset && r.data.tables.Prices.length === 2 && r.data.tables.Products.length === 1, 'incremental price sync');
const store2 = { ...STORE, address: 'Mariahilfer Straße 2' };
r = call('price.submit', receipt({ store: store2, items: [{ product: TOFU, price: 1.99 }] }), bob);
assert(r.data.storeId !== `st${first.clientId}`, 'another address → another store');

// ---------- deleting
const annIds = call('price.submit', first, ann).data.ids;
assert(call('price.delete', { ids: annIds }, bob).error.code === 'forbidden', 'others’ prices can’t be deleted');
assert(call('price.delete', { ids: ['x'] }, ann).error.code === 'invalid_input', 'malformed price id refused');
assert(call('price.delete', { ids: [`q${'9'.repeat(16)}-0`] }, ann).error.code === 'not_found', 'unknown price → not found');
const before = call('prices.sync', { since: 0 }, ann).data;
r = call('price.delete', { ids: annIds }, ann);
assert(r.ok && r.data.tables.Prices.length === 4 && r.data.tables.Prices.every((x) => x.deleted && Object.keys(x).length === 3), 'own receipt deleted (tombstones only)');
r = call('prices.sync', { since: before.rev, epoch: before.epoch }, bob);
assert(r.data.tables.Prices.filter((x) => x.deleted).length === 4, 'deletions reach the other members');
assert(call('prices.sync', { since: 0 }, bob).data.tables.Prices.length === 3, 'a full sync leaves deleted prices out');
assert(call('price.delete', { ids: annIds }, ann).ok, 'deleting again is harmless');
r = call('price.delete', { ids: [`q${second.clientId}-0`] }, admin);
assert(r.ok && r.data.tables.Prices[0].deleted, 'the admin can delete any price');

// ---------- limits
run('PRICE_SUBMITS_PER_USER_PER_DAY = 3;');
let limited = '';
for (let i = 0; i < 4 && !limited; i++) limited = call('price.submit', receipt({ items: [{ product: TOFU, price: 2 }] }), ann).error?.code ?? '';
assert(limited === 'rate_limited', 'submits per day are limited');
run('PRICE_ROWS_PER_USER_PER_DAY = 5;');
assert(call('price.submit', receipt({ items: Array.from({ length: 6 }, () => ({ product: TOFU, price: 2 })) }), bob).error.code === 'rate_limited', 'price lines per day are limited');

// ---------- rows removed by hand reset both scopes
const ep = call('prices.sync', { since: 0 }, ann).data.epoch;
run('onSheetChange({ changeType: "REMOVE_ROW" });');
r = call('prices.sync', { since: 3, epoch: ep }, ann);
assert(r.data.reset && r.data.epoch !== ep, 'a removed row resets the price data on the devices too');

// ---------- tabs gone (a sheet from before this update) while the snapshot is still cached: a write creates them
const cara = member('cara@example.com', 'Cara');
for (const t of PRICE_TABS) delete tabs[t];
r = call('price.submit', { ...receipt(), items: [{ product: { name: { de: 'Salz' } }, price: 0.49 }] }, cara);
assert(r.ok && r.data.ids.length === 1, `a write without the tabs works (${JSON.stringify(r.error)})`);
assert(PRICE_TABS.every((t) => tabs[t][0].includes('id')), 'the tabs were created');
assert(tabs.Prices.length === 2 && tabs.Products.length === 2 && tabs.Stores.length === 1, 'the price and the new product written; the store was known');

console.log('\nall ok');
