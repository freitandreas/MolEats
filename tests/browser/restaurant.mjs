// Browser check of the restaurant import with AI (add and update) and pictures from the web, against a mocked
// Apps Script API, Photon, Nominatim and Wikipedia.
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-restaurant`;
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
// Open now: one place always open, one that opens in two hours (Vienna time)
const [vh, vm] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
const hhmm = (m) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const later = (vh * 60 + vm + 120) % 1440;
const LATER_HOURS = `Mo-Su ${hhmm(later)}-${hhmm(later + 60)}`;
tables.Places.push(
  { id: 'night-owl-ab12cd', rev: 1, name: 'Night Owl Diner', cuisines: ['burger'], address: 'Lerchenfelder Straße 3', postcode: '1070', city: 'Wien', country: 'AT', lat: 48.2045, lng: 16.348, openingHours: '24/7', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', createdBy: 'u2' },
  { id: 'later-bar-ab12cd', rev: 1, name: 'Later Bar', cuisines: ['burger'], address: 'Lerchenfelder Straße 5', postcode: '1070', city: 'Wien', country: 'AT', lat: 48.2046, lng: 16.3485, openingHours: LATER_HOURS, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', createdBy: 'u2' },
);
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
      if (typeof p.hours === 'string') row.hours = { [args.lang]: p.hours };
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
        else next[k] = (k === 'note' || k === 'hours') && typeof v === 'string' ? { [args.lang]: v } : v;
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
      const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
      const rows = args.dishes.map((d, i) => {
        let key = slug(d.nameOrig) || 'dish';
        for (let n = 2; keys[key]; n++) key = slug(d.nameOrig) + '-' + n;
        keys[key] = 1;
        const diet = Object.fromEntries(Object.entries(d.diet || {}).filter(([, v]) => v !== 'unknown'));
        const row = { ...d, diet, key, id: 'd' + args.clientId.slice(0, 12) + '-' + i.toString(36), placeId: place.id, menuId, rev: rev + 1, createdAt: t, createdBy: 'u1' };
        if (row.price === null) delete row.price;
        return put('Dishes', row);
      });
      const hidden = (tables.Dishes || []).filter((o) => !o.deleted && o.placeId === place.id && o.menuId !== menuId).map((o) => put('Dishes', { id: o.id, rev: rev + 1, deleted: true }));
      const menu = put('Menus', { id: menuId, placeId: place.id, method: args.menu.method, currency: args.menu.currency, menuDate: args.menu.menuDate, sources: args.menu.sources, rev: rev + 1, createdAt: t, createdBy: 'u1' });
      const hist = [{ id: 'h' + args.clientId.slice(0, 12), rev: rev + 1, targetType: 'place', targetId: place.id, field: 'menu', oldValue: null, newValue: { menuId, dishes: rows.length, method: args.menu.method }, createdAt: t, createdBy: 'u1' }];
      hist.forEach((h) => put('History', h));
      const next = put('Places', { ...place, rev: rev + 1, currentMenuId: menuId, priceLevel: 2, priceSource: 'menu', priceUpdatedAt: t });
      return written({ Menus: [menu], Dishes: [...rows, ...hidden], Places: [next], History: hist }, { id: menuId });
    }
    case 'place.importPictures': {
      const place = find('Places', args.placeId);
      if (!place) return fail('not_found');
      const rows = [];
      const add = (targetType, targetId, source) => rows.push(put('Photos', { id: 'pw' + Math.random().toString(16).slice(2, 12), rev: rev + 1, targetType, targetId, driveFileId: 'W' + Math.random().toString(16).slice(2, 22), width: 1200, height: 800, source, createdAt: now(), createdBy: 'u1' }));
      for (const pic of args.pictures || []) {
        if (!pic.dish) { add('place', place.id, pic.url.replace(/[^/]*$/, '')); continue; }
        const d = tables.Dishes.find((x) => !x.deleted && x.placeId === place.id && (x.key === pic.dish || x.nameOrig.toLowerCase() === pic.dish.toLowerCase()));
        if (d) add('dish', `${place.id}.${d.key}`, pic.url.replace(/[^/]*$/, ''));
      }
      if (args.scan !== false && place.website) add('place', place.id, place.website);
      if (!rows.length) return ok({ rev, epoch: 'e1', tables: {}, added: 0, found: 0 });
      return written({ Photos: rows }, { added: rows.length, found: rows.length + 2 });
    }
    default:
      return fail('unknown_action');
  }
}

const near = snapshot.tables.Places.find((p) => p.id === 'thai-isaan-kitchen');
function photon(url) {
  const u = new URL(url);
  state.osm.push(`${u.pathname}?${u.searchParams.get('q') ?? ''}|tags=${u.searchParams.getAll('osm_tag').length}|lat=${u.searchParams.get('lat') ?? ''}`);
  if (!u.searchParams.getAll('osm_tag').length && /neubaugasse/i.test(u.searchParams.get('q') || '')) {
    return { features: [{ geometry: { coordinates: [16.3495, 48.2001] }, properties: { osm_type: 'N', osm_id: 77, name: 'Neubaugasse 1', street: 'Neubaugasse', housenumber: '1', postcode: '1070', city: 'Wien', countrycode: 'AT' } }] };
  }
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
  Pho: {}, 'Gỏi cuốn': {},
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
      const res = api(body.action, body.args || {}, body.token);
      // picture imports take a while on the real server
      return body.action === 'place.importPictures' ? void setTimeout(() => json(res), 1200) : json(res);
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

// The assistant's answer about a new restaurant (format moleats.restaurant.v1)
const PHO = {
  format: 'moleats.restaurant.v1',
  status: 'ok',
  restaurant: {
    name: 'Pho Bar', address: 'Neubaugasse 1', postcode: '1070', city: 'Wien', country: 'AT', website: 'https://pho.example/', phone: '+43 1 5550100',
    cuisines: ['vietnamese', 'Northern Vietnamese'], tags: ['takeaway', 'lunch_spot'], priceLevel: 1, currency: 'EUR', menuDate: '2026-11',
    description: { de: 'Kleine Pho-Küche mit Suppen aus dem Norden Vietnams.', en: 'Small pho kitchen with soups from northern Vietnam.' },
    openingHours: 'Mo-Sa 11:00-21:00', hours: { de: 'Küche bis 20:30', en: 'Kitchen until 8.30 pm' }, wikipedia: null, dietEstimate: { vegan: 3, vegetarian: 4 },
  },
  pictures: [
    { url: 'https://pho.example/img/room.jpg', page: 'https://pho.example/' },
    { url: 'https://pho.example/img/bowl.jpg', page: 'https://pho.example/menu', dish: 'Phở Bò' },
    { url: 'https://pho.example/img/logo.svg' },
  ],
  sources: [{ url: 'https://pho.example/menu', date: '2026-11', note: 'own website' }],
  dishes: [
    { section: { orig: 'Suppen', de: 'Suppen', en: 'Soups' }, nameOrig: 'Phở Bò', name: { de: 'Rindfleisch-Pho', en: 'Beef pho' }, price: 13.5, course: 'main', diet: { vegan: 'no', vegetarian: 'no', gluten_free: 'yes', lactose_free: 'yes', halal: 'unknown' }, conceptKey: 'Pho', picture: 'https://pho.example/img/bowl.jpg' },
    { section: { orig: 'Suppen', de: 'Suppen', en: 'Soups' }, nameOrig: 'Phở Chay', name: { de: 'Vegane Pho', en: 'Vegan pho' }, price: 12.5, course: 'main', diet: { vegan: 'yes', vegetarian: 'yes', gluten_free: 'yes', lactose_free: 'yes', halal: 'unknown' }, conceptKey: 'Pho' },
    { section: { orig: 'Vorspeisen', de: 'Vorspeisen', en: 'Starters' }, nameOrig: 'Gỏi Cuốn', name: { de: 'Sommerrollen', en: 'Summer rolls' }, price: 6.5, course: 'starter', diet: { vegan: 'on_request', vegetarian: 'on_request' }, conceptKey: 'Gỏi cuốn', picture: 'https://pho.example/img/rolls.jpg' },
  ],
};
const answer = (o) => 'Here is everything I found:\n\n```json\n' + JSON.stringify(o, null, 1) + '\n```\nSources are listed above.';

const phone = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await browser.defaultBrowserContext().overridePermissions(new URL(BASE).origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);

// 1. sign in on the add page
await phone.goto(BASE + '#/add', { waitUntil: 'networkidle2' });
await phone.waitForSelector('dialog[open] input[type=email]');
await phone.type('dialog[open] input[type=email]', 'ann@x.com');
await phone.click('dialog[open] button[type=submit]');
await phone.waitForSelector('dialog[open] .code-input');
await phone.type('dialog[open] .code-input', '123456');
await phone.waitForSelector('.editor input[type=search]', { timeout: 5000 });
// as members do: from the list to the add page (so "back" has somewhere to go)
await phone.evaluate(() => (location.hash = '#/list'));
await phone.waitForSelector('.list-head .add-btn');
await phone.click('.list-head .add-btn');
await phone.waitForSelector('.editor input[type=search]', { timeout: 5000 });

// 2. not on OpenStreetMap: let the assistant fill it in
await phone.type('.editor input[type=search]', 'Pho Bar');
await sleep(700);
check((await texts(phone, '.editor .btn')).some((s) => s.includes('Let an AI assistant fill it in')), 'AI option on the search step');
await clickText(phone, '.editor .btn', 'Let an AI assistant fill it in');
await phone.waitForSelector('details.ai-panel[open]');
check((await phone.$eval('.editor input', (el) => el.value)) === 'Pho Bar', 'name taken from the search');
await clickText(phone, '.ai-panel .btn-primary', 'Copy prompt');
await sleep(200);
const clip = await phone.evaluate(() => navigator.clipboard.readText());
check(clip.includes('Restaurant: Pho Bar') && clip.includes('"format": "moleats.restaurant.v1"') && clip.includes('vietnamese') && clip.includes('Rules for "pictures"'), 'restaurant prompt copied');
check(!/ann@x\.com|Ann Berg/.test(clip), 'prompt contains nothing about the member');
await phone.screenshot({ path: `${OUT}/r1-ai-panel.png`, fullPage: true });

// 3. a bad answer, then the real one
await fill(phone, '.ai-panel textarea', '{"format":"moleats.restaurant.v1","status":"restaurant_not_found","dishes":[]}');
await clickText(phone, '.ai-panel .btn-primary', 'Read answer');
await sleep(100);
check(((await text(phone, '.ai-panel .problem-box p')) || '').startsWith('The assistant could not find this restaurant'), 'not-found answer explained');
await fill(phone, '.ai-panel textarea', answer(PHO));
await clickText(phone, '.ai-panel .btn-primary', 'Read answer');
await phone.waitForSelector('.ai-result');
check((await text(phone, '.ai-result p')) === 'Details found · 3 dishes · 3 picture links', `answer summary (${await text(phone, '.ai-result p')})`);
const val = (sel) => phone.$eval(sel, (el) => el.value);
check((await val('.editor input[type=url]')) === 'https://pho.example/' && (await val('.editor input[type=tel]')) === '+43 1 5550100', 'website and phone filled in');
check((await val('.editor select')) === 'AT', 'country filled in');
const chips = await texts(phone, '.editor .chip-btn.active');
check(chips.includes('Vietnamese') && chips.includes('Takeaway') && chips.includes('Lunch spot') && chips.includes('€'), `cuisine, tags and price (${chips.join(', ')})`);
const areas = await phone.$$eval('.editor textarea', (els) => els.map((el) => el.value));
check(areas.includes('Mon–Sat 11:00–21:00; Sun closed') && areas.includes('Kitchen until 8.30 pm') && areas.includes('Small pho kitchen with soups from northern Vietnam.'), `opening hours, their note and the description in English (${JSON.stringify(areas)})`);
check((await text(phone, '.hours-preview')) === 'Understood: Mon–Sat 11:00–21:00; Sun closed', `how the hours were understood (${await text(phone, '.hours-preview')})`);
check((await phone.$$('.field.is-ai')).length >= 9, `filled fields marked (${(await phone.$$('.field.is-ai')).length})`);
await phone.waitForFunction(() => document.querySelector('.editor [role=status]')?.textContent.includes('Pin set'), { timeout: 4000 }).catch(() => {});
check((await text(phone, '.editor fieldset [role=status]')) === 'Pin set from the address – please check it.', `pin from the address (${await text(phone, '.editor fieldset [role=status]')})`);
check(state.osm.some((o) => o.startsWith('/api/?Neubaugasse 1, 1070 Wien, Austria|tags=0')), 'address looked up on Photon without the food filter');
check(!!(await phone.$('.picker-map .leaflet-marker-icon')), 'pin on the map');
check(((await text(phone, '.editor > p.muted.small:last-of-type')) || '').includes('3 dishes'), 'menu review announced');
await phone.screenshot({ path: `${OUT}/r2-filled.png`, fullPage: true });

// 4. survives a reload (the assistant app was open meanwhile)
await phone.reload({ waitUntil: 'networkidle2' });
await phone.waitForSelector('.ai-result', { timeout: 5000 });
check((await val('.editor input[type=url]')) === 'https://pho.example/' && (await phone.$$('.field.is-ai')).length >= 9, 'form and answer restored after reload');

// 5. edit the note, keep the hours; save
const noteSel = '.editor label:last-of-type textarea';
await fill(phone, noteSel, 'Tiny place, great broth.');
await phone.click('.editor button[type=submit]');
await phone.waitForFunction(() => location.hash.endsWith('/menu'), { timeout: 5000 }).catch(() => {});
const pc = last('place.create');
const np = pc?.args.place ?? {};
check(np.note === 'Tiny place, great broth.' && np.hours?.de === 'Küche bis 20:30' && np.hours?.en === 'Kitchen until 8.30 pm', `edited note alone, untouched hours note in both languages (${JSON.stringify([np.note, np.hours])})`);
check(np.openingHours === 'Mo-Sa 11:00-21:00; Su off', `opening hours sent in the stored form (${np.openingHours})`);
check(np.dietEstimate?.vegan === 3 && !np.wiki && Math.abs(np.lat - 48.2) < 0.01, 'diet estimate and pin sent');
const newId = pc && JSON.parse(JSON.stringify(state.calls)).find((c) => c.action === 'place.importPictures')?.args.placeId;
const pics1 = state.calls.find((c) => c.action === 'place.importPictures');
check(pics1 && pics1.args.scan === true && JSON.stringify(pics1.args.pictures) === JSON.stringify([{ url: 'https://pho.example/img/room.jpg' }]), `restaurant pictures and website scan started (${JSON.stringify(pics1?.args)})`);
check((await phone.evaluate(() => location.hash)) === `#/place/${newId}/menu`, 'menu review follows');
check((await phone.evaluate(() => localStorage.getItem('moleats.addDraft'))) === null, 'add draft cleared');
await phone.waitForSelector('.dish-edit');
check((await text(phone, '.review-summary strong')) === '3 dishes found.', 'the three dishes to check');
await phone.screenshot({ path: `${OUT}/r3-menu-review.png`, fullPage: true });

// 6. save the menu: dish pictures follow, then the place page
await clickText(phone, '.sticky-actions .btn-primary', 'Save menu');
await phone.waitForFunction((id) => location.hash === `#/place/${id}`, { timeout: 5000 }, newId).catch(() => {});
check((await phone.evaluate(() => location.hash)) === `#/place/${newId}`, 'place page after saving the menu');
const mi = last('menu.import');
check(mi && mi.args.menu.method === 'web' && mi.args.dishes.length === 3, 'menu.import from the web answer');
await sleep(2200);
const pics2 = last('place.importPictures');
check(pics2 && pics2.args.scan === false && JSON.stringify(pics2.args.pictures) === JSON.stringify([{ url: 'https://pho.example/img/bowl.jpg', dish: 'Phở Bò' }, { url: 'https://pho.example/img/rolls.jpg', dish: 'Gỏi Cuốn' }]), `dish pictures imported after the menu (${JSON.stringify(pics2?.args)})`);
await phone.waitForSelector('#menu .dish-row');
check((await phone.$$('#menu img.dish-thumb')).length >= 2, `dish rows with pictures (${(await phone.$$('#menu img.dish-thumb')).length})`);
check(/^(Open until 21:00|Closes soon · 21:00|Closed · opens (tomorrow |Mon )?11:00)$/.test(await text(phone, '.hours-box .open-mark')), `open or closed on the place page (${await text(phone, '.hours-box .open-mark')})`);
check((await text(phone, '.hours-note')) === 'Kitchen until 8.30 pm', 'the note under the hours');
check((await phone.$$('.hours-week tr')).length === 7 && (await phone.$$('.hours-week tr.is-today')).length === 1, 'the week, today marked');
check(!!(await phone.$('.detail-hero img')), 'hero picture');
check(/^Source: pho\.example$/.test(await text(phone, '.detail-hero figcaption a')), `hero credits the website (${await text(phone, '.detail-hero figcaption a')})`);
await phone.click('#menu a.dish-row:has(img.dish-thumb)');
await phone.waitForSelector('.dish-hero figcaption');
check((await text(phone, '.dish-hero figcaption')) === 'Source: pho.example', `dish page credits the website, not the member (${await text(phone, '.dish-hero figcaption')})`);
await phone.screenshot({ path: `${OUT}/r3b-dish.png` });
await phone.evaluate(() => history.back());
await phone.waitForFunction(() => !document.querySelector('.dish-hero'));
check((await text(phone, '.note')) === 'Tiny place, great broth.', 'note shown');
await phone.evaluate(() => history.back());
await sleep(500);
check((await phone.evaluate(() => location.hash)) === '#/list', `back goes to the list, not to the menu review (${await phone.evaluate(() => location.hash)})`);
await phone.goto(BASE + `#/place/${newId}`, { waitUntil: 'networkidle2' });
await phone.waitForSelector('.detail-head h1');
await phone.screenshot({ path: `${OUT}/r4-place.png`, fullPage: true });

// 7. the list card shows the picture
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.card');
check(await phone.$$eval('.card', (els) => els.some((el) => el.textContent.includes('Pho Bar') && el.querySelector('img.card-thumb'))), 'list card with picture');

// 7b. open now: on the cards, and as a filter
const mark = (name) => phone.$$eval('.card', (els, n) => els.find((el) => el.textContent.includes(n))?.querySelector('.open-mark')?.textContent ?? null, name);
check((await mark('Night Owl Diner')) === 'Open 24 hours', `always open (${await mark('Night Owl Diner')})`);
check(/^(Opens \d\d:\d\d|Closed)$/.test((await mark('Later Bar')) ?? ''), `opens later (${await mark('Later Bar')}, ${LATER_HOURS})`);
check((await mark('Kojiro Sushi')) === null, 'no mark without known hours');
await phone.click('button[aria-label="Open filters"]');
await phone.waitForSelector('.sheet label.check');
await phone.$$eval('.sheet label.check', (els) => els.find((el) => el.textContent.startsWith('Open now')).querySelector('input').click());
await sleep(150);
check(/Open now \(opening hours known for \d+ places\)/.test((await texts(phone, '.sheet label.check')).join('|')), 'the filter says how many places have known hours');
await clickText(phone, '.sheet .btn-primary', 'Show');
await sleep(200);
const openCards = await texts(phone, '.card .card-title');
check(openCards.includes('Night Owl Diner') && !openCards.includes('Later Bar') && !openCards.includes('Kojiro Sushi'), `only places open now (${openCards.join(', ')})`);
check((await phone.$$('.card .open-mark.is-closed')).length === 0, 'no closed place listed');
await phone.screenshot({ path: `${OUT}/r4b-open-now.png` });
await phone.evaluate(() => localStorage.removeItem('moleats.filters'));
check((await overflowX(phone)) <= 0, 'list has no horizontal overflow');

// 8. update an existing place with AI
await phone.goto(BASE + '#/place/thai-isaan-kitchen', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.ai-update');
await phone.click('.ai-update');
await phone.waitForSelector('.import-steps');
check((await phone.evaluate(() => location.hash)) === '#/place/thai-isaan-kitchen/import', 'update page route');
check(!(await phone.$('.method-choice')), 'no method choice: one request for everything');
await clickText(phone, '.import-steps .btn-primary', 'Copy prompt');
await sleep(150);
const clip2 = await phone.evaluate(() => navigator.clipboard.readText());
check(clip2.includes('Restaurant: Thai Isaan Kitchen') && clip2.includes('Gumpendorfer'), 'prompt names the place and address');
const thai = snapshot.tables.Places.find((p) => p.id === 'thai-isaan-kitchen');
const upd = {
  ...PHO,
  restaurant: { ...PHO.restaurant, name: 'Thai Isaan Kitchen', address: thai.address, postcode: '1061', city: 'Wien', website: 'https://thai.example/', phone: '+43 1 5550199', cuisines: ['thai'], cuisineDetail: 'Isaan', tags: ['takeaway'], openingHours: undefined, hours: { de: 'Täglich 11–22', en: 'Daily 11am–10pm' }, description: { de: 'Isaan-Küche.', en: 'Isaan food.' }, dietEstimate: { vegan: 4 } },
  pictures: [{ url: 'https://thai.example/img/larb.jpg', dish: 'Larb' }],
  dishes: [],
};
await fill(phone, '.answer-box textarea', answer(upd));
await clickText(phone, '.answer-box .btn-primary', 'Read answer');
await phone.waitForSelector('.facts-review');
const rows = await phone.$$eval('.fact-changes li', (els) => els.map((el) => [el.querySelector('.fact-field').textContent, el.querySelector('input').checked]));
const ticked = Object.fromEntries(rows);
check(ticked['Opening hours'] === true && ticked.Postcode === false && ticked.Website === true && ticked['Good to know'] === true, `empty fields ticked, differing ones not (${JSON.stringify(rows)})`);
check(!('Name' in ticked) && !('Street and number' in ticked), 'unchanged fields not offered');
check((await text(phone, '.facts-review + .sub-head + .muted, .facts-review ~ p.muted')) === 'No menu found.', 'no menu in the answer');
check(((await text(phone, '.pictures-note')) || '').includes('1 picture link'), 'pictures note');
await phone.screenshot({ path: `${OUT}/r5-update-review.png`, fullPage: true });
await phone.$$eval('.fact-changes li', (els) => els.find((el) => el.textContent.includes('Postcode')).querySelector('input').click());
await phone.$$eval('.fact-changes li', (els) => els.find((el) => el.textContent.includes('Phone')).querySelector('input').click());
await clickText(phone, '.sticky-actions .btn-primary', 'Save');
await phone.waitForFunction(() => location.hash === '#/place/thai-isaan-kitchen', { timeout: 5000 }).catch(() => {});
const pu = last('place.update');
const changed = Object.keys(pu?.args.changes ?? {}).sort();
check(pu && pu.args.id === 'thai-isaan-kitchen' && changed.includes('postcode') && changed.includes('openingHours') && changed.includes('website') && pu.args.changes.postcode === '1061', `place.update with the ticked facts (${changed.join(',')})`);
check(pu.args.changes.openingHours === 'Mo-Su 11:00-22:00' && !changed.includes('hours'), 'an older answer’s text hours become the stored form, without a repeated note');
check(!state.calls.some((c, i) => c.action === 'menu.import' && i > state.calls.indexOf(pu)), 'no menu import without dishes');
await sleep(2000);
const pics3 = last('place.importPictures');
check(pics3 && pics3.args.placeId === 'thai-isaan-kitchen' && pics3.args.scan === true && JSON.stringify(pics3.args.pictures) === JSON.stringify([{ url: 'https://thai.example/img/larb.jpg' }]), `pictures with scan, unmatched dish picture counts for the place (${JSON.stringify(pics3?.args)})`);
check(/^(Open until 22:00|Closes soon · 22:00|Closed · opens (tomorrow )?11:00)$/.test(await text(phone, '.hours-box .open-mark')), `new hours shown (${await text(phone, '.hours-box .open-mark')})`);
check((await phone.evaluate(() => localStorage.getItem('moleats.placeImport.thai-isaan-kitchen'))) === null, 'update draft cleared');
await phone.click('.history summary').catch(() => {});
await sleep(200);
check((await texts(phone, '.history-changes li')).some((s) => s.startsWith('Opening hours')), 'history lists the opening hours');

// 9. German, desktop
const desk = await newPage({ width: 1280, height: 860 });
await desk.evaluateOnNewDocument(() => localStorage.setItem('moleats.lang', 'de'));
await desk.goto(BASE + `#/place/thai-isaan-kitchen`, { waitUntil: 'networkidle2' });
await desk.waitForSelector('.hours');
check(/^(Geöffnet bis 22:00|Schließt bald · 22:00|Geschlossen · öffnet (morgen )?11:00)$/.test(await text(desk, '.hours-box .open-mark')), `German opening hours (${await text(desk, '.hours-box .open-mark')})`);
await desk.click('.hours-box summary');
check((await texts(desk, '.hours-week th')).join(' ') === 'Mo Di Mi Do Fr Sa So' && (await text(desk, '.hours-week tr.is-today td')) === '11:00–22:00', 'German week');
check((await text(desk, '.ai-update')) === 'Details, Karte und Bilder mit KI aktualisieren', 'German update button');
await desk.screenshot({ path: `${OUT}/r6-desktop-de.png` });

console.log('\nAPI calls:', state.calls.map((c) => `${c.action}${c.token ? '*' : ''}`).join(' '));
console.log('OSM:', state.osm.join(' · '));
const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
console.log('--- console');
console.log(logs.filter((l) => !l.includes('[vite-plugin-pwa]') && !l.includes('Banner not shown')).join('\n') || '(none)');
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
await browser.close();
