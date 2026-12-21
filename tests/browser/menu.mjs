// Browser check of the Phase 4 menu import and dish page against a mocked Apps Script API, Photon and Nominatim.
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-menu`;
rmSync(profileDir, { recursive: true, force: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/snap/bin/chromium',
  headless: true,
  userDataDir: profileDir,
  args: ['--no-first-run', '--disable-gpu', '--lang=en-GB'],
});
const snapshot = JSON.parse(readFileSync(`${ROOT}/public/snapshot.json`, 'utf8'));
const png = readFileSync(`${ROOT}/public/icon-192.png`);
const TOKEN = `s${'1'.repeat(15)}.${'ab'.repeat(32)}.${'Q'.repeat(22)}`;

const tables = JSON.parse(JSON.stringify(snapshot.tables));
for (const t of ['Users', 'Ratings', 'Comments', 'Photos', 'History', 'Menus', 'Dishes']) tables[t] ??= [];
tables.Users.push({ id: 'u1', rev: 1, name: 'Ann Berg', role: 'admin' }, { id: 'u2', rev: 1, name: 'Bob Kim', role: 'member' });
tables.Ratings.push({ id: 'rbob', rev: 1, targetType: 'place', targetId: 'thai-isaan-kitchen', userId: 'u2', overall: 5, details: { food: 5 }, diets: { vegan: 5 }, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', createdBy: 'u2' });
tables.Comments.push({ id: 'cbob', rev: 1, targetType: 'place', targetId: 'thai-isaan-kitchen', kind: 'comment', text: 'Best larb in town!\nTry the som tam.', createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z', createdBy: 'u2' });
let rev = snapshot.rev || 1;
const state = { me: null, calls: [], images: [], osm: [], previews: [], wiki: [] };
const ok = (data) => ({ ok: true, v: 1, data });
const fail = (code, data) => ({ ok: false, v: 1, error: { code, message: code, data } });
const now = () => new Date().toISOString();
const find = (t, id) => tables[t].find((r) => r.id === id && !r.deleted);
const put = (t, row) => {
  const i = tables[t].findIndex((r) => r.id === row.id);
  if (i >= 0) tables[t][i] = row;
  else tables[t].push(row);
  return row;
};
const written = (w, extra = {}) => ok({ rev: ++rev, epoch: 'e1', tables: w, ...extra });

function api(action, args, token) {
  state.calls.push({ action, args: { ...args, image: args.image ? args.image.slice(0, 8) : undefined }, token: !!token });
  if (action !== 'sync' && !action.startsWith('auth.') && !token) return fail('unauthorized');
  switch (action) {
    case 'sync': {
      const base = args.since ? { rev, epoch: 'e1', upToDate: true } : { rev, epoch: 'e1', reset: true, tables };
      return ok(token && state.me ? { ...base, me: state.me } : base);
    }
    case 'auth.request':
      return ok({ status: 'sent' });
    case 'auth.verifyCode':
      state.me = { id: 'u1', rev: 5, email: 'ann@x.com', name: 'Ann Berg', role: 'admin', status: 'active', lang: 'en', avatarPhotoId: '', saved: [] };
      return ok({ token: TOKEN, me: state.me });
    case 'rating.set': {
      const cur = tables.Ratings.find((r) => !r.deleted && r.userId === 'u1' && r.targetId === args.targetId);
      const row = { ...(cur ?? { id: 'r' + args.clientId.slice(0, 16), createdAt: now(), createdBy: 'u1' }), rev: rev + 1, targetType: args.targetType, targetId: args.targetId, userId: 'u1', overall: args.overall, updatedAt: now() };
      if (Object.keys(args.details || {}).length) row.details = args.details; else delete row.details;
      if (Object.keys(args.diets || {}).length) row.diets = args.diets; else delete row.diets;
      return written({ Ratings: [put('Ratings', row)] });
    }
    case 'rating.delete': {
      const cur = tables.Ratings.find((r) => !r.deleted && r.userId === 'u1' && r.targetId === args.targetId);
      return written({ Ratings: [put('Ratings', { id: cur.id, rev: rev + 1, deleted: true })] });
    }
    case 'comment.create': {
      const id = 'c' + args.clientId.slice(0, 16);
      const row = { id, rev: rev + 1, targetType: args.targetType, targetId: args.targetId, kind: 'comment', text: args.text.trim(), createdAt: now(), updatedAt: now(), createdBy: 'u1' };
      if (args.parentId) row.parentId = find('Comments', args.parentId)?.parentId || args.parentId;
      return written({ Comments: [put('Comments', row)] }, { id });
    }
    case 'comment.update': {
      const cur = find('Comments', args.id);
      return written({ Comments: [put('Comments', { ...cur, rev: rev + 1, text: args.text, updatedAt: now() })] });
    }
    case 'comment.delete': {
      return written({ Comments: [put('Comments', { id: args.id, rev: rev + 1, deleted: true })] });
    }
    case 'photo.add': {
      state.images.push({ target: `${args.targetType}:${args.targetId}`, head: args.image.slice(0, 4), kb: Math.round((args.image.length * 3) / 4 / 1024) });
      const id = 'p' + args.clientId.slice(0, 16);
      const row = { id, rev: rev + 1, targetType: args.targetType, targetId: args.targetId, driveFileId: 'D' + args.clientId.slice(0, 20), width: 800, height: 600, createdAt: now(), createdBy: 'u1', ...(args.source ? { source: args.source } : {}) };
      return written({ Photos: [put('Photos', row)] }, { id });
    }
    case 'place.previewImage':
      state.previews.push(args.url);
      if (/tasca|thai/.test(args.url)) return ok({ found: true, image: png.toString('base64'), mime: 'image/png', source: args.url.replace('https://', 'https://www.') });
      return ok({ found: false, reason: 'none' });
    case 'photo.delete':
      return written({ Photos: [put('Photos', { id: args.id, rev: rev + 1, deleted: true })] });
    case 'save.set': {
      const key = `${args.targetType}:${args.targetId}`;
      const list = (state.me.saved || []).filter((k) => k !== key);
      state.me = { ...state.me, saved: args.saved ? [key, ...list] : list };
      return ok({ saved: state.me.saved });
    }
    case 'place.create': {
      const p = args.place;
      const id = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + args.clientId.slice(0, 6);
      const dupe = tables.Places.find((o) => !o.deleted && p.osmId && o.osmId === p.osmId);
      if (dupe) return fail('duplicate', { id: dupe.id, name: dupe.name });
      const row = { ...p, id, rev: rev + 1, createdAt: now(), createdBy: 'u1', updatedAt: now(), updatedBy: 'u1' };
      if (typeof p.note === 'string') row.note = { [args.lang]: p.note };
      return written({ Places: [put('Places', row)] }, { id });
    }
    case 'place.update': {
      const cur = find('Places', args.id);
      const next = { ...cur, rev: rev + 1, updatedAt: now(), updatedBy: 'u1' };
      const hist = [];
      for (const [k, v] of Object.entries(args.changes)) {
        if (k === 'lat' || k === 'lng') continue;
        hist.push({ id: 'h' + Math.random().toString(16).slice(2, 13), rev: rev + 1, targetType: 'place', targetId: cur.id, field: k, oldValue: cur[k] ?? null, newValue: v, createdAt: next.updatedAt, createdBy: 'u1' });
        if (v === '' || v === null || (Array.isArray(v) && !v.length)) delete next[k];
        else next[k] = k === 'note' ? { [args.lang]: v } : v;
      }
      if ('lat' in args.changes) {
        hist.push({ id: 'h' + Math.random().toString(16).slice(2, 13), rev: rev + 1, targetType: 'place', targetId: cur.id, field: 'location', oldValue: [cur.lat, cur.lng], newValue: [args.changes.lat, args.changes.lng], createdAt: next.updatedAt, createdBy: 'u1' });
        next.lat = args.changes.lat;
        next.lng = args.changes.lng;
      }
      hist.forEach((h) => put('History', h));
      return written({ Places: [put('Places', next)], History: hist }, { changed: hist.length });
    }
    case 'place.delete':
      return written({ Places: [put('Places', { id: args.id, rev: rev + 1, deleted: true })] });
    case 'menu.import': {
      const place = find('Places', args.placeId);
      const menuId = 'm' + args.clientId;
      const t = now();
      const keys = {};
      // as the server: the old price of a dish whose price changed (Menus.js markPriceChanges_)
      const old = Object.fromEntries((tables.Dishes || []).filter((o) => !o.deleted && o.placeId === place.id).map((o) => [o.key, o]));
      const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
      const rows = args.dishes.map((d, i) => {
        let key = slug(d.nameOrig) || 'dish';
        for (let n = 2; keys[key]; n++) key = slug(d.nameOrig) + '-' + n;
        keys[key] = 1;
        const diet = Object.fromEntries(Object.entries(d.diet || {}).filter(([, v]) => v !== 'unknown'));
        const row = { ...d, diet, key, id: 'd' + args.clientId.slice(0, 12) + '-' + i.toString(36), placeId: place.id, menuId, rev: rev + 1, createdAt: t, createdBy: 'u1' };
        if (row.price === null) delete row.price;
        const o = old[key];
        if (o && typeof o.price === 'number' && typeof row.price === 'number') {
          if (o.price !== row.price) Object.assign(row, { prevPrice: o.price, prevAt: (find('Menus', o.menuId)?.menuDate || '').slice(0, 7) });
          else if (o.prevPrice) Object.assign(row, { prevPrice: o.prevPrice, prevAt: o.prevAt });
        }
        return put('Dishes', row);
      });
      const hidden = (tables.Dishes || []).filter((o) => !o.deleted && o.placeId === place.id && o.menuId !== menuId).map((o) => put('Dishes', { id: o.id, rev: rev + 1, deleted: true }));
      const menu = put('Menus', { id: menuId, placeId: place.id, method: args.menu.method, currency: args.menu.currency, menuDate: args.menu.menuDate, sources: args.menu.sources, rev: rev + 1, createdAt: t, createdBy: 'u1' });
      const hist = [{ id: 'h' + args.clientId.slice(0, 12), rev: rev + 1, targetType: 'place', targetId: place.id, field: 'menu', oldValue: null, newValue: { menuId, dishes: rows.length, method: args.menu.method }, createdAt: t, createdBy: 'u1' }];
      hist.forEach((h) => put('History', h));
      const next = put('Places', { ...place, rev: rev + 1, currentMenuId: menuId, priceLevel: 2, priceSource: 'menu', priceUpdatedAt: t });
      return written({ Menus: [menu], Dishes: [...rows, ...hidden], Places: [next], History: hist }, { id: menuId });
    }
    default:
      return fail('unknown_action');
  }
}

const near = snapshot.tables.Places.find((p) => p.id === 'thai-isaan-kitchen');
function photon(url) {
  const u = new URL(url);
  state.osm.push(`${u.pathname}?${u.searchParams.get('q') ?? ''}|tags=${u.searchParams.getAll('osm_tag').length}|lat=${u.searchParams.get('lat') ?? ''}`);
  if (u.pathname === '/reverse') {
    return { features: [{ geometry: { coordinates: [+u.searchParams.get('lon'), +u.searchParams.get('lat')] }, properties: { osm_type: 'W', osm_id: 1, name: 'x', street: 'Rua das Flores', housenumber: '12', postcode: '4050-262', city: 'Porto', countrycode: 'PT' } }] };
  }
  const q = (u.searchParams.get('q') || '').toLowerCase();
  if (!q.startsWith('tas') && !q.startsWith('thai')) return { features: [] };
  return {
    features: [
      { geometry: { coordinates: [-9.1393, 38.7223] }, properties: { osm_type: 'N', osm_id: 555, osm_value: 'restaurant', name: 'Tasca do Chico', street: 'Rua do Diário de Notícias', housenumber: '39', postcode: '1200-141', city: 'Lisboa', countrycode: 'PT' } },
      { geometry: { coordinates: [near.lng, near.lat] }, properties: { osm_type: 'N', osm_id: 1416644636, osm_value: 'restaurant', name: 'Thai Isaan Kitchen', street: 'Gumpendorfer Straße', housenumber: '91', postcode: '1060', city: 'Wien', countrycode: 'AT' } },
    ],
  };
}


// Wikipedia: known articles (one reached through a redirect), one missing
const WIKI = {
  Papaya: {}, 'Fish sauce': {}, Tofu: {}, 'Som tam': {}, 'Kung Pao chicken': {}, Larb: {}, 'Mango sticky rice': {},
  'Mapo tofu': { extract: 'Mapo tofu is a popular Chinese dish from Sichuan province. It consists of tofu set in a spicy sauce.\nSecond paragraph.', de: 'Mapo Doufu' },
};
function wikipedia(url) {
  const u = new URL(url);
  const p = u.searchParams;
  state.wiki.push(`${u.hostname.slice(0, 2)}:${p.get('prop')}:${p.get('titles')}`);
  const titles = (p.get('titles') || '').split('|');
  const normalized = [], redirects = [], pages = [];
  for (const asked of titles) {
    let title = asked.replace(/_/g, ' ');
    title = title[0].toUpperCase() + title.slice(1);
    if (title !== asked) normalized.push({ from: asked, to: title });
    if (title === 'Kung pao chicken') { redirects.push({ from: title, to: 'Kung Pao chicken' }); title = 'Kung Pao chicken'; }
    if (u.hostname.startsWith('de.')) {
      pages.push({ title, extract: 'Mapo Doufu ist ein Gericht aus Sichuan.', fullurl: 'https://de.wikipedia.org/wiki/Mapo_Doufu' });
      continue;
    }
    const known = WIKI[title];
    if (!known) { pages.push({ title, missing: true }); continue; }
    const file = encodeURIComponent(title.replace(/ /g, '_'));
    const page = { title, thumbnail: { source: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}.jpg/${p.get('pithumbsize') || 120}px-${file}.jpg` } };
    if (p.get('prop').includes('extracts')) {
      Object.assign(page, { extract: known.extract || `${title} is food.`, fullurl: `https://en.wikipedia.org/wiki/${title.replace(/ /g, '_')}` });
      if (known.de) page.langlinks = [{ lang: 'de', title: known.de }];
    }
    pages.push(page);
  }
  return { batchcomplete: true, query: { normalized, redirects, pages } };
}

const logs = [];
async function newPage(viewport) {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => { localStorage.setItem('moleats.privacyNotice', '1'); localStorage.setItem('moleats.tour', 'declined'); }); // banner: see kitchen.mjs, tour: tour.mjs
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
    if (url.startsWith('https://photon.komoot.io/')) return json(photon(url));
    if (/^https:\/\/(en|de)\.wikipedia\.org\/w\/api\.php/.test(url)) return json(wikipedia(url));
    if (url.startsWith('https://upload.wikimedia.org/')) return req.respond({ status: 200, contentType: 'image/png', body: png });
    if (url.startsWith('https://nominatim.openstreetmap.org/')) {
      state.osm.push('nominatim ' + new URL(url).searchParams.get('osm_ids'));
      return json([{ extratags: { cuisine: 'portuguese;fado', 'contact:phone': '+351 21 343 1040', website: 'https://tasca.example', 'payment:cash': 'yes', 'payment:cards': 'no' } }]);
    }
    if (url.startsWith('https://lh3.googleusercontent.com/') || url.startsWith('https://tile.openstreetmap.org/')) {
      return req.respond({ status: 200, contentType: 'image/png', body: png });
    }
    return req.continue();
  });
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  return page;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page, sel) => page.$eval(sel, (el) => el.textContent.trim()).catch(() => null);
const texts = (page, sel) => page.$$eval(sel, (els) => els.map((el) => el.textContent.trim()));
let failures = 0;
const check = (cond, msg) => {
  if (!cond) failures++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} - ${msg}`);
};
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const last = (action) => [...state.calls].reverse().find((c) => c.action === action);
const clickText = (page, sel, t) =>
  page.$$eval(sel, (els, t) => {
    const el = els.find((e) => e.textContent.trim() === t || e.textContent.trim().startsWith(t));
    if (!el) return false;
    el.click();
    return true;
  }, t);

const fill = (page, sel, value, ev = 'input') =>
  page.$eval(sel, (el, v, ev) => {
    el.value = v;
    el.dispatchEvent(new Event(ev, { bubbles: true }));
  }, value, ev);

const SEC = { main: { orig: 'Hauptspeisen', de: 'Hauptspeisen', en: 'Mains' } };
const dish1 = { section: { orig: 'Vorspeisen', de: 'Vorspeisen', en: 'Starters' }, nameOrig: 'Som Tam', name: { de: 'Papayasalat', en: 'Papaya salad' }, price: '8,50 €', course: 'starter', diet: { vegan: 'on_request', vegetarian: 'on_request', gluten_free: 'yes', lactose_free: 'yes', halal: 'unknown' }, ingredients: [{ de: 'Papaya', en: 'Papaya', wiki: 'Papaya' }, { de: 'Fischsauce', en: 'Fish sauce', wiki: 'Fish_sauce' }], conceptKey: 'Som tam' };
const dish2 = { section: SEC.main, nameOrig: 'Mapo Tofu', name: { de: 'Mapo-Tofu', en: 'Mapo tofu' }, description: { de: 'Seidentofu in scharfer Bohnensauce', en: 'Silken tofu in spicy bean sauce' }, price: 13.9, course: 'main', diet: { vegan: 'yes', vegetarian: 'yes', gluten_free: 'unknown', lactose_free: 'yes', halal: 'unknown' }, ingredients: [{ de: 'Tofu', en: 'Tofu', wiki: 'tofu' }, { de: 'Doubanjiang', en: 'Doubanjiang', wiki: 'Doubanjiang' }], conceptKey: 'Mapo tofu' };
const dish3 = { section: SEC.main, nameOrig: 'Gong Bao Gai', name: { de: 'Gong-Bao-Huhn', en: 'Kung pao chicken' }, price: null, course: 'main', diet: { vegan: 'no', vegetarian: 'no', lactose_free: 'yes' }, conceptKey: 'Kung pao chicken' };
const dish4 = { section: SEC.main, nameOrig: 'Larb Gai', name: { de: 'Larb mit Huhn', en: 'Larb with chicken' }, price: 14.5, course: 'main', diet: { vegan: 'no', vegetarian: 'no', gluten_free: 'yes', lactose_free: 'yes', halal: 'unknown' }, conceptKey: 'Larb' };
const dish5 = { section: { orig: 'Desserts', de: 'Desserts', en: 'Desserts' }, nameOrig: 'Mango Sticky Rice', name: { de: 'Mango mit Klebreis', en: 'Mango sticky rice' }, price: 7, course: 'dessert', diet: { vegan: 'yes', vegetarian: 'yes', gluten_free: 'yes', lactose_free: 'yes' }, conceptKey: 'Mango sticky rice' };
const junk = { nameOrig: 'Extra Rice', price: 3, course: 'side' };
const head = { format: 'moleats.menu.v1', status: 'ok', restaurant: { name: 'Thai Isaan Kitchen', currency: 'EUR', menuDate: '2026-10', priceLevel: 2 }, sources: [{ note: 'photos' }] };
const full1 = JSON.stringify({ ...head, dishes: [dish1, dish2, dish3, dish4] }, null, 1);
const cut = 'Here is the menu you asked for:\n\n```json\n' + full1.slice(0, full1.indexOf('"Larb Gai"') + 20);
const rest = 'Sure, here is the rest:\n```json\n' + JSON.stringify({ format: 'moleats.menu.v1', status: 'ok', restaurant: { currency: 'EUR' }, dishes: [dish3, dish4, dish5, junk] }) + '\n```';

const phone = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
// a phone's share menu: records what was handed over
await phone.evaluateOnNewDocument(() => {
  window.__shared = [];
  navigator.share = async (data) => {
    window.__shared.push({ text: data.text, files: (data.files || []).map((f) => `${f.name}|${f.type}`) });
  };
  navigator.canShare = (data) => !data.files || data.files.every((f) => f.type.startsWith('image/'));
});
await browser.defaultBrowserContext().overridePermissions(new URL(BASE).origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
await phone.goto(BASE + '#/place/thai-isaan-kitchen', { waitUntil: 'networkidle2' });
await phone.waitForSelector('#menu');
await sleep(400);

// 1. visitor: empty menu section, import asks to sign in
check((await text(phone, '#menu .muted')) === 'No menu imported yet.', 'no menu yet');
await clickText(phone, '#menu .btn', 'Import menu');
await phone.waitForSelector('dialog[open] input[type=email]');
check((await text(phone, 'dialog[open] .muted')) === 'Sign in to import a menu.', 'import → sign-in with reason');
await phone.type('dialog[open] input[type=email]', 'ann@x.com');
await phone.click('dialog[open] button[type=submit]');
await phone.waitForSelector('dialog[open] .code-input');
await phone.type('dialog[open] .code-input', '123456');
await sleep(800);

// 2. choose photos, copy the prompt
await clickText(phone, '#menu .btn', 'Import menu');
await phone.waitForSelector('.method-choice');
check((await phone.evaluate(() => location.hash)) === '#/place/thai-isaan-kitchen/menu', 'import page route');
check((await texts(phone, '.method-choice strong')).join('|') === 'From photos of the menu|Look it up online', 'two ways offered');
await phone.screenshot({ path: `${OUT}/m1-choose.png` });
await clickText(phone, '.method-choice', 'From photos');
await phone.waitForSelector('.import-steps');
await clickText(phone, '.import-steps .btn-primary', 'Copy prompt');
await sleep(200);
const clip = await phone.evaluate(() => navigator.clipboard.readText());
check(clip.includes('Restaurant: Thai Isaan Kitchen') && clip.includes('Gumpendorfer') && clip.includes('photos I attach') && clip.includes('"format": "moleats.menu.v1"'), 'prompt copied with restaurant and photo task');
check(!/ann@x\.com|Ann Berg/.test(clip), 'prompt contains nothing about the member');
check((await text(phone, '.import-steps .btn-primary')) === 'Copied', 'copy button confirms');

// 2b. share to the assistant, with photos of the menu
check((await texts(phone, '.import-steps li:first-child .btn')).join('|') === 'Copied|Share to assistant|Add photos', `share buttons next to copy (${(await texts(phone, '.import-steps li:first-child .btn')).join('|')})`);
const [chooser] = await Promise.all([phone.waitForFileChooser(), clickText(phone, '.import-steps .btn', 'Add photos')]);
await chooser.accept([`${ROOT}/public/icon-192.png`, `${ROOT}/public/icon-512.png`]);
await sleep(150);
await clickText(phone, '.import-steps .share-btn', 'Share with 2 photos');
await sleep(200);
const shared = await phone.evaluate(() => window.__shared);
check(shared.length === 1 && shared[0].text === clip && shared[0].files.join() === 'icon-192.png|image/png,icon-512.png|image/png', `prompt and photos handed to the share menu (${JSON.stringify(shared.map((s) => s.files))})`);
check((await text(phone, '.import-steps .share-btn')) === 'Share to assistant', 'photos cleared after sharing');

// 3. an answer without data
await fill(phone, '.answer-box textarea', 'Sorry, I cannot read the photos.');
await clickText(phone, '.answer-box .btn-primary', 'Read answer');
await sleep(100);
check(((await text(phone, '.problem-box p')) || '').startsWith('No menu data found'), 'no-data problem explained');
check((await texts(phone, '.problem-box .btn')).some((s) => s.includes('Copy request to resend')), 'resend request offered');

// 4. a cut-off answer
await fill(phone, '.answer-box textarea', cut);
await clickText(phone, '.answer-box .btn-primary', 'Read answer');
await phone.waitForSelector('.dish-edit');
check((await text(phone, '.review-summary strong')) === '3 dishes found.', 'three complete dishes kept');
check(((await text(phone, '.more-box p')) || '').includes('stopped after 3 dishes (last: “Gong Bao Gai”)'), 'cut-off explained with last dish');
check((await texts(phone, '.import-notices li')).some((s) => s.startsWith('1 price was converted')), 'price conversion notice');
await phone.waitForFunction(() => document.querySelector('.wiki-status')?.textContent.startsWith('Wikipedia:'), { timeout: 5000 }).catch(() => {});
check((await text(phone, '.wiki-status')) === 'Wikipedia: 6 of 7 links found; the others are left out.', `wikipedia checked (${await text(phone, '.wiki-status')})`);
check((await phone.$$('.dish-edit img.dish-edit-thumb')).length === 3, 'thumbnails for the three dishes');
check((await texts(phone, '.dish-edit-issues')).join('|') === 'no price', 'missing price flagged');

// 5. the draft survives a reload (phones drop the page while the assistant app is open)
await phone.reload({ waitUntil: 'networkidle2' });
await phone.waitForSelector('.dish-edit');
check((await text(phone, '.review-summary strong')) === '3 dishes found.', 'draft restored after reload');

// 6. the rest of the menu
await clickText(phone, '.more-box .btn-primary', 'Copy follow-up request');
await sleep(150);
const clip2 = await phone.evaluate(() => navigator.clipboard.readText());
check(clip2.includes('after the dish "Gong Bao Gai"'), 'follow-up request names the last dish');
await fill(phone, '.more-box textarea', rest);
await clickText(phone, '.more-box .btn-primary', 'Add dishes');
await sleep(200);
check((await text(phone, '.review-summary strong')) === '6 dishes found.', `rest added without duplicates (${await text(phone, '.review-summary strong')})`);
check(!(await phone.$('.more-box')), 'cut-off box gone');

// 7. edits: price, a diet mark, remove one
const items = await phone.$$('.dish-edit');
const names = await phone.$$eval('.dish-edit-name', (els) => els.map((e) => e.value));
check(names.join('|') === 'Som Tam|Mapo Tofu|Gong Bao Gai|Larb Gai|Mango Sticky Rice|Extra Rice', `dish order (${names.join('|')})`);
await phone.$$eval('.dish-edit-price', (els) => {
  els[2].value = '12,90';
  els[2].dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(100);
check(!(await texts(phone, '.dish-edit-issues')).includes('no price'), 'price issue cleared');
const larbHalal = (await phone.$$('.dish-edit'))[3];
await (await larbHalal.$$('.diet-toggle'))[4].click(); // halal: not stated → yes
await sleep(50);
const extra = (await phone.$$('.dish-edit'))[5];
await (await extra.$('.icon-btn')).click();
await sleep(100);
check((await phone.$$('.dish-edit')).length === 5, 'dish removed');
check((await text(phone, '.sticky-actions .btn-primary')) === 'Save menu (5 dishes)', 'save button counts dishes');
check((await overflowX(phone)) <= 0, 'no sideways scrolling on the review page');
await phone.screenshot({ path: `${OUT}/m2-review.png`, fullPage: true });

// 8. save
await clickText(phone, '.sticky-actions .btn-primary', 'Save menu');
await phone.waitForFunction(() => location.hash === '#/place/thai-isaan-kitchen', { timeout: 5000 }).catch(() => {});
await sleep(500);
const mi = last('menu.import');
const sent = mi?.args.dishes ?? [];
check(mi && mi.args.menu.method === 'photo' && mi.args.menu.currency === 'EUR' && mi.args.menu.menuDate === '2026-10' && sent.length === 5, 'menu.import sent');
check(sent[0].price === 8.5 && sent[2].price === 12.9 && sent[3].diet.halal === 'yes' && !('halal' in sent[0].diet), 'prices and diet edits sent');
check(sent[2].conceptKey === 'Kung Pao chicken', `redirected title stored canonically (${sent[2].conceptKey})`);
check(sent[1].ingredients.map((x) => x.wiki ?? '-').join('|') === 'Tofu|-', `missing ingredient article left out (${JSON.stringify(sent[1].ingredients)})`);
check(sent.every((d) => d.image?.startsWith('https://upload.wikimedia.org/')) && sent[1].image.endsWith('/330px-Mapo_tofu.jpg'), `Wikipedia pictures stored with the dishes, menu size (${sent[1].image})`);
check(!state.calls.some((c) => c.action === 'place.importPictures'), 'no picture import without picture links');
check((await phone.evaluate(() => localStorage.getItem('moleats.menuDraft.thai-isaan-kitchen'))) === null, 'draft cleared');

// 9. the menu on the place page
await phone.waitForSelector('#menu .dish-row');
check((await texts(phone, '#menu .menu-group summary span:first-child')).join('|') === 'Starters|Mains|Desserts', 'sections in menu order');
check((await texts(phone, '#menu .dish-name')).join('|') === 'Papaya salad|Mapo tofu|Kung pao chicken|Larb with chicken|Mango sticky rice', 'dish names in English');
check((await phone.$$('#menu img.dish-thumb')).length === 5, 'dish rows show pictures');
check((await texts(phone, '#menu .dish-price'))[0] === '€8.50', `price formatted (${(await texts(phone, '#menu .dish-price'))[0]})`);
check(((await text(phone, '#menu .menu-meta')) || '').startsWith('5 dishes · as of Oct 2026 · read from photos by AI · imported by Ann Berg'), `menu meta (${await text(phone, '#menu .menu-meta')})`);
await phone.select('#menu .menu-diet select', 'vegan');
await sleep(100);
check((await texts(phone, '#menu .dish-name')).join('|') === 'Papaya salad|Mapo tofu|Mango sticky rice', 'vegan filter keeps fitting and on-request dishes');
check((await texts(phone, '#menu .dish-row .diet-mark.is-request'))[0] === 'VG', 'on-request mark');
await phone.select('#menu .menu-diet select', '');
check((await text(phone, '.history summary')) !== null, 'history present');
await phone.click('.history summary');
check((await texts(phone, '.history-changes li')).some((s) => s.includes('Imported with 5 dishes')), 'history: menu imported');
await phone.$eval('#menu', (el) => el.scrollIntoView()); await sleep(200); await phone.screenshot({ path: `${OUT}/m3-menu.png` });

// 10. the dish page
await clickText(phone, '#menu .dish-row', 'Mapo tofu');
await phone.waitForSelector('dialog[open] .dish-sheet');
check((await phone.evaluate(() => location.hash)) === '#/place/thai-isaan-kitchen/dish/mapo-tofu', 'dish route');
await phone.waitForSelector('dialog[open] .wiki-about', { timeout: 5000 }).catch(() => {});
check((await text(phone, 'dialog[open] .dish-hero figcaption')) === 'Picture: Wikipedia', 'Wikipedia picture when no member photo');
check(((await text(phone, 'dialog[open] .wiki-about p')) || '').startsWith('Mapo tofu is a popular Chinese dish'), 'Wikipedia intro (first paragraph)');
check((await texts(phone, 'dialog[open] .ingredient span:last-child')).join('|') === 'Tofu|Doubanjiang', 'ingredients listed');
check((await phone.$$('dialog[open] a.ingredient')).length === 1, 'only the found ingredient links to Wikipedia');
check((await texts(phone, 'dialog[open] .dish-diets li')).join('|') === 'Vegan yes|Vegetarian yes|Gluten-free not stated|Lactose-free yes|Halal not stated', 'diet details');
await phone.click('dialog[open] .dish-rating .star-input button:nth-child(5)');
await sleep(400);
const rd = last('rating.set');
check(rd && rd.args.targetType === 'dish' && rd.args.targetId === 'thai-isaan-kitchen.mapo-tofu' && rd.args.overall === 5, `dish rating sent (${JSON.stringify(rd?.args)})`);
check(((await text(phone, 'dialog[open] .dish-rating p')) || '').startsWith('★ 5.0 · 1 rating'), `dish average shown (${await text(phone, 'dialog[open] .dish-rating p')})`);
await phone.type('dialog[open] .composer textarea', 'Very good, ask for extra spicy.');
await clickText(phone, 'dialog[open] .composer button[type=submit]', 'Post');
await sleep(500);
const cd = last('comment.create');
check(cd && cd.args.targetType === 'dish' && cd.args.targetId === 'thai-isaan-kitchen.mapo-tofu', 'dish comment sent');
check((await texts(phone, 'dialog[open] .comment-text')).includes('Very good, ask for extra spicy.'), 'dish comment shown');
check((await overflowX(phone)) <= 0, 'no sideways scrolling with the dish page');
await phone.screenshot({ path: `${OUT}/m4-dish.png` });
await phone.click('dialog[open] .sheet-head .icon-btn');
await sleep(300);
check((await phone.evaluate(() => location.hash)) === '#/place/thai-isaan-kitchen', 'closing returns to the place');
check((await texts(phone, '#menu .menu-best .dish-name')).join('|') === 'Mapo tofu', 'recommended by members');
check((await phone.$$('#menu .dish-score')).length >= 1, 'dish score on the menu');

// 11. update: the online way, an assistant without web access
await clickText(phone, '#menu .link-btn', 'Update menu');
await phone.waitForSelector('.method-choice');
check((await text(phone, '.page-top h1')) === 'Update menu', 'update title');
await clickText(phone, '.method-choice', 'Look it up online');
await phone.waitForSelector('.import-steps');
await fill(phone, '.answer-box textarea', '```json\n{"format":"moleats.menu.v1","status":"cannot_browse","dishes":[]}\n```');
await clickText(phone, '.answer-box .btn-primary', 'Read answer');
await sleep(100);
check(((await text(phone, '.problem-box p')) || '').startsWith('Your assistant cannot look things up online'), 'cannot-browse explained');
await clickText(phone, '.problem-box .btn', 'Use photos instead');
await sleep(100);
check(((await text(phone, '.import-steps li:nth-child(2) strong')) || '').includes('attach the photos'), 'switched to photos');

// 11a. the new menu's prices compared with the current one
const menu2 = { ...head, restaurant: { ...head.restaurant, menuDate: '2026-12' }, dishes: [{ ...dish1, price: 8.5 }, { ...dish2, price: 14.9 }, { ...dish4, price: 145 }, { ...dish5, price: 6.5 }] };
await fill(phone, '.answer-box textarea', '```json\n' + JSON.stringify(menu2) + '\n```');
await clickText(phone, '.answer-box .btn-primary', 'Read answer');
await phone.waitForSelector('.dish-edit');
check(/Compared with the current menu: 2 dishes dearer \(on average \+\d+(\.\d)?%\), 1 cheaper \([-−]7\.1%\)\./.test(await text(phone, '.review-changes')), `changes against the current menu (${await text(phone, '.review-changes')})`);
const editRow = (name) => phone.$$eval('.dish-edit', (els, n) => { const el = els.find((e) => e.querySelector('.dish-edit-name').value === n); return el ? [el.querySelector('.change-badge')?.textContent ?? '', el.querySelector('.dish-edit-issues')?.textContent ?? ''] : null; }, name);
check((await editRow('Mapo Tofu'))[0] === '↑ +7.2%', `dearer dish marked (${(await editRow('Mapo Tofu'))[0]})`);
check((await editRow('Larb Gai'))[1].startsWith('Big change from €14.50'), `a misread price is flagged (${(await editRow('Larb Gai'))[1]})`);
check((await editRow('Som Tam'))[0] === '', 'unchanged price: no mark');
await phone.screenshot({ path: `${OUT}/m7-price-review.png`, fullPage: true });
await phone.$$eval('.dish-edit', (els) => {
  const input = els.find((e) => e.querySelector('.dish-edit-name').value === 'Larb Gai').querySelector('.dish-edit-price');
  input.value = '14.90';
  input.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(100);
check((await editRow('Larb Gai'))[1] === '' && (await editRow('Larb Gai'))[0] === '↑ +2.8%', `corrected price: no warning (${JSON.stringify(await editRow('Larb Gai'))})`);
await clickText(phone, '.sticky-actions .btn-primary', 'Save');
await phone.waitForFunction(() => location.hash === '#/place/thai-isaan-kitchen', { timeout: 5000 }).catch(() => {});
await phone.waitForSelector('#menu .menu-changes');
check(/^Compared with earlier menus: 2 dishes dearer \(on average \+5%\), 1 cheaper \([-−]7\.1%\)\.$/.test(await text(phone, '#menu .menu-changes')), `menu sums up the changes (${await text(phone, '#menu .menu-changes')})`);
const rowBadge = (name) => phone.$$eval('#menu .menu-group .dish-row', (els, n) => els.find((e) => e.querySelector('.dish-name').textContent === n)?.querySelector('.change-badge')?.textContent ?? '', name);
check((await rowBadge('Mapo tofu')) === '↑ +7.2%' && /^↓ [-−]7\.1%$/.test(await rowBadge('Mango sticky rice')) && (await rowBadge('Papaya salad')) === '', `dish rows show their change (${[await rowBadge('Mapo tofu'), await rowBadge('Mango sticky rice'), await rowBadge('Papaya salad')].join(' | ')})`);
await phone.goto(BASE + '#/place/thai-isaan-kitchen/dish/mapo-tofu', { waitUntil: 'networkidle2' });
await phone.waitForSelector('dialog[open] .dish-price-lg');
check((await text(phone, 'dialog[open] .dish-price-lg')) === '€14.90 ↑ +7.2% was €13.90 (Oct 2026)', `dish page: old price and when (${await text(phone, 'dialog[open] .dish-price-lg')})`);
await phone.screenshot({ path: `${OUT}/m8-price-dish.png` });

// 11b. searching a dish lists the restaurant and says which dish matched
await phone.goto(BASE + '#/place/thai-isaan-kitchen', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.searchbox input');
await phone.type('.searchbox input', 'larb');
await sleep(400);
check((await texts(phone, '.card-title')).includes('Thai Isaan Kitchen'), 'dish search finds the restaurant');
check((await texts(phone, '.card-dishes')).includes('Larb with chicken'), `matching dish shown on the card (${(await texts(phone, '.card-dishes')).join('|')})`);
await phone.screenshot({ path: `${OUT}/m6-search.png` });
await phone.$eval('.searchbox input', (el) => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });

// 12. a dish link that no longer exists; German dish page on desktop
await phone.goto(BASE + '#/place/thai-isaan-kitchen/dish/old-dish', { waitUntil: 'networkidle2' });
await phone.waitForSelector('dialog[open]');
check((await text(phone, 'dialog[open] .sheet-body .muted')) === 'This dish is no longer on the menu.', 'gone dish explained');

const desk = await newPage({ width: 1280, height: 860 });
await desk.evaluateOnNewDocument(() => localStorage.setItem('moleats.lang', 'de'));
await desk.goto(BASE + '#/place/thai-isaan-kitchen/dish/mapo-tofu', { waitUntil: 'networkidle2' });
await desk.waitForSelector('dialog[open] .wiki-about', { timeout: 6000 }).catch(() => {});
check(((await text(desk, 'dialog[open] .wiki-about p')) || '').startsWith('Mapo Doufu ist'), 'German Wikipedia intro');
check((await text(desk, 'dialog[open] .sheet-head h2')) === 'Mapo-Tofu', 'German dish name');
await sleep(400);
await desk.screenshot({ path: `${OUT}/m5-desktop-de.png` });

console.log('\nAPI calls:', state.calls.map((c) => `${c.action}${c.token ? '*' : ''}`).join(' '));
console.log('Wikipedia:', state.wiki.join(' · '));
const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
console.log('--- console');
console.log(logs.filter((l) => !l.includes('[vite-plugin-pwa]')).join('\n') || '(none)');
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
await browser.close();
