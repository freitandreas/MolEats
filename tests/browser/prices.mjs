// Browser check of the grocery prices against a mocked Apps Script API: members only, price changes,
// markets compared, the receipt import (prompt → answer → review → save), the receipt page with its
// comparison, the product page with its chart, prices from the shelf, the shopping-list hints, deleting.
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-prices`;
rmSync(profileDir, { recursive: true, force: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/snap/bin/chromium',
  headless: true,
  userDataDir: profileDir,
  args: ['--no-first-run', '--disable-gpu', '--lang=en-GB'],
});
const snapshot = JSON.parse(readFileSync(`${ROOT}/public/snapshot.json`, 'utf8'));
const catalog = JSON.parse(readFileSync(`${ROOT}/public/nutrition/foods.json`, 'utf8'));
const png = readFileSync(`${ROOT}/public/icon-192.png`);
const fid = (name) => catalog.foods.find((f) => f.en === name)?.id;
const [TOFU, BANANA] = ['Tofu, firm', 'Banana'].map(fid);

const tables = JSON.parse(JSON.stringify(snapshot.tables));
for (const t of ['Users', 'Ratings', 'Comments', 'Photos', 'History', 'Recipes', 'RecipeVersions', 'CustomFoods']) tables[t] ??= [];
tables.Users.push({ id: 'u1', rev: 1, name: 'Ann Berg', role: 'member' });
const rev = Math.max(snapshot.rev || 1, 2);

/* ---------- the group's prices (members only) ---------- */
const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const BILLA = 'st' + 'a'.repeat(16);
const HOFER = 'st' + 'b'.repeat(16);
const pd = (c) => `pd${c.repeat(16)}-0`;
const [OAT_B, OAT_H, TOFU_B, TOFU_H, BAN] = ['1', '2', '3', '4', '5'].map(pd);
const unit = (p, price) => (p.loose ? { unitPrice: price, per: 'kg' } : p.unit === 'g' ? { unitPrice: Math.round((price / p.size) * 1e6) / 1e3, per: 'kg' } : p.unit === 'ml' ? { unitPrice: Math.round((price / p.size) * 1e6) / 1e3, per: 'l' } : { unitPrice: price, per: 'pack' });
const pt = {
  rev: 1,
  epoch: 'p1',
  Stores: [
    { id: BILLA, rev: 1, chain: 'BILLA', address: 'Neubaugasse 1', postcode: '1070', city: 'Wien', country: 'AT', currency: 'EUR' },
    { id: HOFER, rev: 1, chain: 'HOFER', address: 'Lerchenfelder Str. 2', city: 'Wien', country: 'AT', currency: 'EUR' },
  ],
  Products: [
    { id: OAT_B, rev: 1, name: { de: 'Haferdrink', en: 'Oat drink' }, brand: 'BILLA Bio', size: 1000, unit: 'ml', aisle: 'drinks', aliases: [{ c: 'billa', t: 'billa bio haferdrink' }] },
    { id: OAT_H, rev: 1, name: { de: 'Haferdrink', en: 'Oat drink' }, brand: 'Natur aktiv', size: 1000, unit: 'ml', aisle: 'drinks' },
    { id: TOFU_B, rev: 1, name: { de: 'Tofu natur', en: 'Tofu' }, brand: 'Ja! Natürlich', size: 200, unit: 'g', food: TOFU, aisle: 'legumes' },
    { id: TOFU_H, rev: 1, name: { de: 'Tofu natur', en: 'Tofu' }, brand: 'Gut Bio', size: 200, unit: 'g', food: TOFU, aisle: 'legumes' },
    { id: BAN, rev: 1, name: { de: 'Bananen', en: 'Bananas' }, loose: true, food: BANANA, aisle: 'fruit' },
  ],
  Prices: [],
};
let qn = 0;
const priceRow = (storeId, productId, date, price, extra = {}) => {
  const p = pt.Products.find((x) => x.id === productId);
  const id = `q${(++qn).toString(16).padStart(16, '0')}-0`;
  return { id, rev: 1, storeId, productId, date, price, qty: 1, ...unit(p, price), currency: 'EUR', source: 'receipt', ...extra };
};
pt.Prices.push(
  priceRow(BILLA, OAT_B, day(-80), 1.39),
  priceRow(BILLA, OAT_B, day(-36), 1.49),
  priceRow(HOFER, OAT_H, day(-110), 0.89),
  priceRow(HOFER, OAT_H, day(-30), 0.99),
  priceRow(BILLA, TOFU_B, day(-20), 2.29),
  priceRow(HOFER, TOFU_H, day(-19), 1.99),
  priceRow(BILLA, TOFU_H, day(-50), 2.19),
  priceRow(BILLA, BAN, day(-25), 1.99),
  priceRow(HOFER, BAN, day(-24), 1.79),
);

const state = { calls: [], tokens: 0, sessions: new Map() };
const ok = (data) => ({ ok: true, v: 1, data });
const fail = (code) => ({ ok: false, v: 1, error: { code, message: code } });
const hex = (n) => n.toString(16).repeat(15).slice(0, 15);

function submit(args) {
  if (!/^[0-9a-f]{12,32}$/.test(args.clientId ?? '')) return fail('invalid_input');
  const cid = args.clientId.slice(0, 16);
  const ids = args.items.map((_, i) => `q${cid}-${i}`);
  if (pt.Prices.some((p) => p.id === ids[0])) return ok({ rev: pt.rev, epoch: pt.epoch, tables: {}, ids });
  const r = ++pt.rev;
  const written = { Stores: [], Products: [], Prices: [] };
  let store = args.store.id ? pt.Stores.find((s) => s.id === args.store.id) : null;
  if (!store) {
    store = { id: `st${cid}`, rev: r, ...args.store };
    pt.Stores.push(store);
    written.Stores.push(store);
  }
  args.items.forEach((it, i) => {
    let p = it.product.id ? pt.Products.find((x) => x.id === it.product.id) : null;
    if (!p) {
      p = { id: `pd${cid}-${i}`, rev: r, ...it.product };
      pt.Products.push(p);
      written.Products.push(p);
    }
    const row = { id: ids[i], rev: r, storeId: store.id, productId: p.id, date: args.date, price: it.price, qty: it.qty ?? 1, ...unit(p, it.price), currency: store.currency, source: args.source, ...(it.regular ? { regular: it.regular } : {}) };
    pt.Prices.push(row);
    written.Prices.push(row);
  });
  return ok({ rev: r, epoch: pt.epoch, tables: written, ids, storeId: store.id, products: written.Prices.map((x) => x.productId) });
}

function api(action, args, token) {
  state.calls.push({ action, args, token });
  const sid = token ? token.split('.')[0] : '';
  const s = state.sessions.get(sid);
  if (action !== 'sync' && !action.startsWith('auth.') && !s) return fail('unauthorized');
  switch (action) {
    case 'sync': {
      const base = args.since ? { rev, epoch: 'e1', upToDate: true } : { rev, epoch: 'e1', reset: true, tables };
      if (token && !s) return ok({ ...base, session: 'invalid' });
      return ok(s ? { ...base, me: s.me } : base);
    }
    case 'auth.request':
      return ok({ status: 'sent' });
    case 'auth.verifyCode': {
      const id = 's' + hex(++state.tokens);
      const me = { id: 'u1', rev: 5, email: args.email, name: 'Ann Berg', role: 'member', status: 'active', lang: 'en', avatarPhotoId: '', avatar: null, saved: [] };
      state.sessions.set(id, { id, me });
      return ok({ token: `${id}.${'ab'.repeat(32)}.${'Q'.repeat(22)}`, me });
    }
    case 'auth.signOut':
      state.sessions.delete(sid);
      return ok({ signedOut: true });
    case 'prices.sync':
      if (args.epoch === pt.epoch && args.since === pt.rev) return ok({ rev: pt.rev, epoch: pt.epoch, upToDate: true });
      return ok({ rev: pt.rev, epoch: pt.epoch, reset: true, tables: { Stores: pt.Stores, Products: pt.Products, Prices: pt.Prices } });
    case 'price.submit':
      return submit(args);
    case 'price.delete': {
      const r = ++pt.rev;
      const rows = [];
      for (const id of args.ids) {
        const p = pt.Prices.find((x) => x.id === id);
        if (!p) return fail('not_found');
        p.deleted = true;
        p.rev = r;
        rows.push({ id, rev: r, deleted: true });
      }
      return ok({ rev: r, epoch: pt.epoch, tables: { Prices: rows } });
    }
    case 'device.list':
    case 'device.update':
      return ok({ devices: [] });
    case 'relay.sync':
      return ok({ messages: [], sent: [], devices: [] });
    default:
      return fail('unknown_action');
  }
}

const logs = [];
async function newPage(context, viewport) {
  const page = await context.newPage();
  await page.setViewport(viewport);
  await page.setRequestInterception(true);
  page.on('dialog', (d) => void d.accept());
  page.on('request', (req) => {
    const url = req.url();
    const json = (body) => req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
    if (url.startsWith('https://script.google.com/')) {
      const body = JSON.parse(req.postData() || '{}');
      return json(api(body.action, body.args || {}, body.token));
    }
    if (/^https:\/\/(en|de)\.wikipedia\.org\//.test(url)) return json({ batchcomplete: true, query: { pages: [] } });
    if (url.startsWith('https://upload.wikimedia.org/') || url.startsWith('https://tile.openstreetmap.org/')) return req.respond({ status: 200, contentType: 'image/png', body: png });
    return req.continue();
  });
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.evaluateOnNewDocument(() => { localStorage.setItem('moleats.privacyNotice', '1'); localStorage.setItem('moleats.tour', 'declined'); });
  return page;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page, sel) => page.$eval(sel, (el) => el.textContent.trim().replace(/\s+/g, ' ')).catch(() => null);
const texts = (page, sel) => page.$$eval(sel, (els) => els.map((el) => el.textContent.trim().replace(/\s+/g, ' ')));
let failures = 0;
const check = (cond, msg) => {
  if (!cond) failures++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} - ${msg}`);
};
const clickText = (page, sel, t) =>
  page.$$eval(sel, (els, t) => {
    const el = els.find((e) => e.textContent.trim().replace(/\s+/g, ' ') === t || e.textContent.trim().replace(/\s+/g, ' ').startsWith(t));
    if (!el) return false;
    el.click();
    return true;
  }, t);
const fill = (page, sel, value) =>
  page.$eval(sel, (el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
/** Fills the input of the label whose caption is `caption` (inside `scope`). */
const fillLabeled = (page, scope, caption, value) =>
  page.$$eval(`${scope} label`, (labels, caption, v) => {
    const l = labels.find((x) => x.querySelector(':scope > span')?.textContent.trim() === caption);
    const input = l?.querySelector('input, select');
    if (!input) return false;
    input.value = v;
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    return true;
  }, caption, value);
const hash = (page) => page.evaluate(() => location.hash);
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const last = (action) => [...state.calls].reverse().find((c) => c.action === action);
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(150);
  }
  return false;
};

check(!!(TOFU && BANANA), 'catalog has the test foods');
const ctx = browser.defaultBrowserContext();
await ctx.overridePermissions(new URL(BASE).origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const phone = await newPage(ctx, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

// 1. members only
await phone.goto(BASE + '#/recipes/prices', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.prices-page');
check((await text(phone, '.recipe-tabs a.active')) === 'Prices', 'prices tab');
check(!!(await phone.$('.prices-signin')), 'signed out: asks to sign in');
check(!state.calls.some((c) => c.action === 'prices.sync'), 'no price request when signed out');
await phone.click('.prices-signin .btn');
await phone.waitForSelector('dialog[open] input[type=email]');
check(((await text(phone, 'dialog[open]')) || '').includes('grocery prices'), 'sign-in names the reason');
await phone.type('dialog[open] input[type=email]', 'ann@x.com');
await phone.click('dialog[open] button[type=submit]');
await phone.waitForSelector('dialog[open] .code-input');
await phone.type('dialog[open] .code-input', '123456');
await phone.waitForSelector('.account-btn');
await phone.waitForSelector('.prices-actions');
await waitFor(async () => (await phone.$$('.index-row')).length > 0);

// 2. overview: changes, markets, search
const changes = await texts(phone, '.prices-page .detail-section:nth-of-type(2) .price-row');
check(changes.length === 2 && changes[0].startsWith('Oat drink') && changes[0].includes('HOFER') && changes[0].includes('+11%') && changes[1].includes('+7.2%'), `dearer: latest change per chain, newest first (${changes.join(' / ')})`);
check(!changes.some((c) => c.includes('Tofu')), 'one price is not a change');
await clickText(phone, '.segmented-sm button', 'Cheaper');
await sleep(50);
check(((await text(phone, '.prices-page .detail-section:nth-of-type(2)')) || '').includes('Nothing got cheaper'), 'cheaper: none');
await clickText(phone, '.segmented-sm button', 'Dearer');
const index = await texts(phone, '.index-row');
check(index.length === 2 && index[0].startsWith('HOFER') && index[0].includes('cheaper') && index[1].startsWith('BILLA') && index[1].includes('dearer') && index[1].includes('2 products'), `markets compared (${index.join(' / ')})`);
await fill(phone, '.prices-page input[type=search]', 'hafer');
await sleep(100);
const found = await texts(phone, '.prices-page .detail-section:nth-of-type(1) .price-row');
check(found.length === 2 && found.every((f) => f.startsWith('Oat drink')), 'search finds the German name');
check(found.some((f) => f.includes('cheapest at')) === false && found.some((f) => f.includes('/l')), 'latest unit price per product');
await fill(phone, '.prices-page input[type=search]', '');
check((await overflowX(phone)) <= 0, 'prices page fits the phone');
await phone.screenshot({ path: `${OUT}/p1-prices.png`, fullPage: true });

// 3. a receipt: prompt → answer → review → save
await clickText(phone, '.prices-actions a', 'Add receipt');
await phone.waitForSelector('.receipt-page .import-steps');
check((await hash(phone)) === '#/prices/receipt', 'receipt route');
await clickText(phone, '.import-steps .btn', 'Copy prompt');
await sleep(200);
const prompt = await phone.evaluate(() => navigator.clipboard.readText());
check(prompt.includes('moleats.receipt.v1') && prompt.includes('"items"'), 'receipt prompt copied');
await fill(phone, '.answer-box textarea', 'Sorry, the photo is too blurry.');
await clickText(phone, '.answer-box .btn', 'Read answer');
await phone.waitForSelector('.problem-box');
check(((await text(phone, '.problem-box')) || '').includes('no receipt data'), 'no data: says so');
check(((await text(phone, '.problem-box .btn')) || '').includes('Copy request'), 'offers the request to resend');
const answer = {
  format: 'moleats.receipt.v1',
  status: 'ok',
  store: { chain: 'BILLA', address: 'Neubaugasse 1', postcode: '1070', city: 'Wien', country: 'AT' },
  date: day(-1),
  currency: 'EUR',
  total: 8.68,
  items: [
    { text: 'BILLA Bio Haferdrink', name: { de: 'Haferdrink', en: 'Oat drink' }, brand: 'BILLA Bio', size: 1, unit: 'l', qty: 2, price: 1.59, aisle: 'drinks' },
    { text: 'Bananen', name: { de: 'Bananen', en: 'Bananas' }, loose: true, weight: 0.8, price: 2.09, generic: 'Banana', aisle: 'fruit' },
    { text: 'JA NAT TOFU NATUR', name: { de: 'Tofu natur', en: 'Tofu' }, brand: 'Ja! Natürlich', size: 200, unit: 'g', price: 1.99, regular: 2.29, generic: 'Tofu, firm' },
    { text: 'Bio Karotten 1kg', name: { de: 'Bio-Karotten', en: 'Organic carrots' }, size: 1, unit: 'kg', price: 1.59, generic: 'Carrot', aisle: 'veg' },
    { text: 'Pfand', kind: 'deposit', lineTotal: 0.25 },
  ],
};
await fill(phone, '.answer-box textarea', `Here you go:\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``);
await clickText(phone, '.answer-box .btn', 'Read answer');
await phone.waitForSelector('.receipt-editor');
check((await text(phone, '.receipt-store .receipt-known strong')) === 'BILLA · Neubaugasse 1, Wien', 'known store recognised');
const lines = await texts(phone, '.receipt-line');
check(lines.length === 4, 'four items, deposit left out');
check(lines[0].includes('known') && lines[0].includes('+6.7%') && lines[0].includes('was €1.49'), `known product, dearer than last time (${lines[0]})`);
check(lines[1].includes('known') && lines[1].includes('+5'), `loose goods by the receipt name (${lines[1]})`);
check(lines[2].includes('offer, normally €2.29') && !lines[2].includes('%'), 'offer: no price change');
check(lines[3].includes('new'), 'new product');
check(((await text(phone, '.receipt-editor .section-head')) || '').includes('2 dearer than last time'), 'dearer count');
check(((await text(phone, '.receipt-sum')) || '').includes('€8.43') && !(await phone.$('.receipt-sum.is-off')), 'sum plus deposit matches the total');
check(((await text(phone, '.receipt-editor')) || '').includes('Pfand (€0.25)'), 'deposit listed as left out');
await phone.click('.receipt-line:nth-child(4) .receipt-line-main');
await phone.waitForSelector('.receipt-line-edit');
check(await phone.$eval('.receipt-line-edit', (el) => [...el.querySelectorAll('input')].some((i) => i.value === 'Bio-Karotten')), 'line editor shows the names');
check(((await text(phone, '.receipt-line-edit')) || '').includes('Food: Carrot'), 'food from the catalog');
check((await overflowX(phone)) <= 0, 'receipt editor fits the phone');
await phone.screenshot({ path: `${OUT}/p2-receipt-review.png`, fullPage: true });
await clickText(phone, '.receipt-editor .btn-primary', 'Save prices');
await waitFor(async () => /^#\/prices\/receipt\/[0-9a-f]{16}$/.test(await hash(phone)));
const rid = (await hash(phone)).split('/').pop();
const sub = last('price.submit').args;
check(sub.source === 'receipt' && sub.store.id === BILLA && sub.date === day(-1) && sub.items.length === 4, 'submitted with the known store');
check(sub.items[0].product.id === OAT_B && sub.items[0].text === 'BILLA Bio Haferdrink' && sub.items[0].qty === 2 && sub.items[0].price === 1.59, 'known product by id, with its receipt text');
check(sub.items[1].product.id === BAN && sub.items[1].qty === 0.8, 'loose goods: kg as quantity');
check(sub.items[2].regular === 2.29, 'regular price sent');
check(sub.items[3].product.name.de === 'Bio-Karotten' && sub.items[3].product.size === 1000 && sub.items[3].product.unit === 'g' && sub.items[3].product.aisle === 'veg' && !!sub.items[3].product.food, 'new product with pack, aisle and food');
check(!JSON.stringify(sub).includes('ann@x.com'), 'no email in the prices');
check(sub.clientId.slice(0, 16) === rid, 'receipt id = request id');

// 4. the receipt page: changes and other markets
await phone.waitForSelector('.receipt-view .receipt-rows');
check((await text(phone, '.receipt-view h1')) === 'BILLA', 'receipt page');
check(((await text(phone, '.receipt-summary')) || '').includes('2 dearer'), 'receipt summary: 2 dearer');
const rows = await texts(phone, '.receipt-rows .price-row');
check(rows.length === 4 && rows[1].includes('At HOFER: €1.79/kg') && !rows[0].includes('At '), `cheaper at another chain, same product only (${rows[1]})`);
check(rows[0].includes('€3.18'), 'line total = 2 × price');
check((await overflowX(phone)) <= 0, 'receipt page fits the phone');
await phone.screenshot({ path: `${OUT}/p3-receipt.png`, fullPage: true });
await phone.goto(BASE + '#/recipes/prices', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.prices-actions');
check(((await texts(phone, '.prices-page .detail-section:last-of-type .price-row'))[0] || '').startsWith('BILLA · Neubaugasse 1, Wien'), 'receipt under My receipts');
const after = await texts(phone, '.prices-page .detail-section:nth-of-type(2) .price-row');
check(after.some((c) => c.startsWith('Oat drink') && c.includes('BILLA') && c.includes('+6.7%')), 'the new price shows as a change');

// 5. a product: chain prices, chart, table
await phone.goto(BASE + `#/prices/product/${TOFU_H}`, { waitUntil: 'networkidle2' });
await phone.waitForSelector('.product-page .price-chart svg');
check((await text(phone, '.product-page h1')) === 'Tofu', 'product page');
const chains = await texts(phone, '.product-page section:first-of-type .price-row');
check(chains.length === 2 && chains[0].startsWith('HOFER') && chains[0].includes('cheapest'), 'latest price per chain, cheapest first');
check((await texts(phone, '.chart-legend li')).join('|') === 'BILLA|HOFER', 'legend names both chains');
check((await phone.$$('.chart-series circle')).length === 2, 'a marker per price');
const box = await phone.$eval('.price-chart svg', (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
await phone.mouse.move(box.x + box.w - 20, box.y + box.h / 2);
await sleep(100);
check(((await text(phone, '.chart-tip')) || '').includes('HOFER') && ((await text(phone, '.chart-tip')) || '').includes('€9.95/kg'), 'tooltip with the price per kg');
check((await phone.$$('.price-table tbody tr')).length === 2, 'all prices as a table');
check(((await text(phone, '.product-page')) || '').includes('Same food, other products'), 'other products of the same food');
await phone.screenshot({ path: `${OUT}/p4-product.png`, fullPage: true });
await clickText(phone, '.product-page .btn', 'Add to shopping list');
await sleep(100);

// 5b. trends: overall, per chain, per shop, per product
await phone.goto(BASE + '#/recipes/prices', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.price-trends .trend-chart svg');
const hero = await text(phone, '.price-trends .trend-hero');
check(/^\+\d+%/.test(hero) && hero.includes('All shops, since'), `overall trend: up, like the oat drinks (${hero})`);
check((await texts(phone, '.price-trends .chart-legend li')).join('|') === 'All shops|BILLA|HOFER', 'all shops and both chains');
check((await phone.$$('.price-trends .trend-table tbody tr')).length >= 3, 'trend as a table');
await phone.evaluate(() => document.querySelector('.price-trends').scrollIntoView());
await phone.screenshot({ path: `${OUT}/p4b-trends.png` });
await clickText(phone, '.index-row a', 'BILLA');
await phone.waitForSelector('.chain-page');
await sleep(300);
check((await text(phone, '.chain-page h1')) === 'BILLA' && /2 prices|shop/.test(await text(phone, '.chain-page > p.muted')), 'chain page');
check(/^\+\d+% BILLA, since/.test(await text(phone, '.chain-page .trend-hero')), `BILLA trend (${await text(phone, '.chain-page .trend-hero')})`);
const here = await texts(phone, '.chain-page section:last-of-type .price-row');
check(here.length >= 4 && here.some((h) => h.startsWith('Oat drink') && /\+\d/.test(h)), `products bought at BILLA with their change (${here.join(' / ')})`);
await phone.click('.chain-page section:nth-of-type(2) .price-row');
await phone.waitForSelector('.store-page');
await sleep(300);
check((await text(phone, '.store-page h1')) === 'BILLA' && (await text(phone, '.store-page > p.muted')).includes('Neubaugasse 1'), 'store page');
check(/^\+\d+%/.test(await text(phone, '.store-page .trend-hero')) && (await texts(phone, '.store-page .chart-legend li')).join('|') === 'All BILLA|This shop', `store trend next to its chain (${await text(phone, '.store-page .trend-hero')} · ${(await texts(phone, '.store-page .chart-legend li')).join('|')})`);
await phone.goto(BASE + `#/prices/product/${OAT_H}`, { waitUntil: 'networkidle2' });
await phone.waitForSelector('.product-page .price-chart svg');
check(/^\+11%/.test(await text(phone, '.product-page .trend-hero')), `product trend (${await text(phone, '.product-page .trend-hero')})`);

// 6. shopping list: where it is cheapest
await phone.goto(BASE + '#/recipes/shopping', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.shop-list');
await fill(phone, '.shop-add input', 'Oat drink');
await phone.click('.shop-add button[type=submit]');
await phone.waitForSelector('.price-hints .hint-chains');
const hints = await texts(phone, '.hint-chains li');
check(hints.length === 2 && hints[0].startsWith('HOFER') && hints[0].includes('€2.98') && hints[1].startsWith('BILLA') && hints[1].includes('+€0.80'), `chains compared by the list (${hints.join(' / ')})`);
check(((await text(phone, '.price-hints')) || '').includes('2 of 2 items'), 'items with a price');
await clickText(phone, '.price-hints .link-btn', 'Show per item');
await sleep(50);
check((await phone.$$('.hint-items .price-row')).length === 2, 'per item');
check((await overflowX(phone)) <= 0, 'shopping page fits the phone');
await phone.screenshot({ path: `${OUT}/p5-shopping.png`, fullPage: true });

// 7. prices from the shelf
await phone.goto(BASE + '#/prices/shelf', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.receipt-editor .receipt-line-edit');
check(!(await phone.$('.import-steps')), 'shelf: straight to the editor');
check(await phone.$eval('.receipt-editor .btn-primary', (b) => b.disabled), 'cannot save empty');
check(((await text(phone, '.receipt-problems')) || '').includes('Enter the chain and the city'), 'says what is missing');
await fillLabeled(phone, '.store-fields', 'Known store', HOFER);
await sleep(50);
check((await text(phone, '.receipt-store .receipt-known strong')) === 'HOFER · Lerchenfelder Str. 2, Wien', 'known store picked');
await fillLabeled(phone, '.receipt-line-edit', 'Name (German)', 'Hafer Barista');
await fillLabeled(phone, '.receipt-line-edit', 'Price', '2,49');
await fillLabeled(phone, '.receipt-line-edit', 'Pack size', '1000');
await fillLabeled(phone, '.receipt-line-edit', 'Unit', 'ml');
await sleep(50);
check(!(await phone.$eval('.receipt-editor .btn-primary', (b) => b.disabled)), 'ready to save');
await clickText(phone, '.receipt-editor .btn-primary', 'Save prices');
await waitFor(async () => /^#\/prices\/receipt\//.test(await hash(phone)));
const shelf = last('price.submit').args;
check(shelf.source === 'shelf' && shelf.store.id === HOFER && shelf.items[0].price === 2.49 && shelf.items[0].product.name.de === 'Hafer Barista' && shelf.items[0].product.size === 1000, 'shelf price submitted');
await phone.waitForSelector('.receipt-view');
check(((await text(phone, '.receipt-summary')) || '').includes('Shelf prices (1)'), 'shown as shelf prices');

// 8. delete the receipt and its prices
await phone.goto(BASE + `#/prices/receipt/${rid}`, { waitUntil: 'networkidle2' });
await phone.waitForSelector('.receipt-view .receipt-rows');
await clickText(phone, '.receipt-actions .btn', 'Delete receipt and prices');
await waitFor(async () => (await hash(phone)) === '#/recipes/prices');
const del = last('price.delete');
check(del && del.args.ids.length === 4 && del.args.ids.every((id) => id.startsWith(`q${rid}-`)), 'its four prices deleted');
check(pt.Prices.filter((p) => p.id.startsWith(`q${rid}-`)).every((p) => p.deleted), 'server rows are tombstones');
await phone.waitForSelector('.prices-actions');
const mine = await texts(phone, '.prices-page .detail-section:last-of-type .price-row');
check(mine.length === 1 && mine[0].includes('HOFER'), 'only the shelf prices left in My receipts');

// 9. the desktop
const desk = await newPage(ctx, { width: 1280, height: 860 });
await desk.goto(BASE + `#/prices/product/${OAT_B}`, { waitUntil: 'networkidle2' });
await desk.waitForSelector('.product-page');
await waitFor(async () => !!(await desk.$('.price-chart svg')));
check(!!(await desk.$('.price-chart svg')), 'desktop: chart');
check(!(await desk.$('.chart-legend')), 'one chain: no legend');
await desk.screenshot({ path: `${OUT}/p6-product-desktop.png`, fullPage: true });

const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
const errors = logs.filter((l) => l.startsWith('[pageerror]') || (l.startsWith('[error]') && !l.includes('Failed to load resource')));
check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
