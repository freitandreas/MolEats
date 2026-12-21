// Offline write queue (generated from contrib.mjs's mock): changes made without a connection stay on the
// device, survive a reload, go out in order when the connection is back, and refused ones are listed.
// Browser check of the Phase 3 contribution UI against a mocked Apps Script API, Photon and Nominatim.
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-offline`;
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
for (const t of ['Users', 'Ratings', 'Comments', 'Photos', 'History']) tables[t] ??= [];
tables.Users.push({ id: 'u1', rev: 1, name: 'Ann Berg', role: 'admin' }, { id: 'u2', rev: 1, name: 'Bob Kim', role: 'member' });
tables.Ratings.push({ id: 'rbob', rev: 1, targetType: 'place', targetId: 'thai-isaan-kitchen', userId: 'u2', overall: 5, details: { food: 5 }, diets: { vegan: 5 }, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', createdBy: 'u2' });
tables.Comments.push({ id: 'cbob', rev: 1, targetType: 'place', targetId: 'thai-isaan-kitchen', kind: 'comment', text: 'Best larb in town!\nTry the som tam.', createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z', createdBy: 'u2' });
let rev = snapshot.rev || 1;
const state = { me: null, calls: [], images: [], osm: [], previews: [] };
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
      const row = { ...(cur ?? { id: 'r' + args.clientId.slice(0, 16), createdAt: now(), createdBy: 'u1' }), rev: rev + 1, targetType: 'place', targetId: args.targetId, userId: 'u1', overall: args.overall, updatedAt: now() };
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
    case 'place.importPictures': {
      const place = find('Places', args.placeId);
      if (!place) return fail('not_found');
      state.previews.push({ placeId: args.placeId, scan: args.scan, wiki: args.wiki, pictures: args.pictures || [] });
      const rows = [];
      const add = (source) => rows.push(put('Photos', { id: 'pw' + Math.random().toString(16).slice(2, 12), rev: rev + 1, targetType: 'place', targetId: place.id, driveFileId: 'W' + Math.random().toString(16).slice(2, 22), width: 1200, height: 800, source, hash: Math.random().toString(16).slice(2, 18), createdAt: now(), createdBy: 'u1' }));
      for (const pic of args.pictures || []) add(pic.url.replace(/[^/]*$/, ''));
      if (args.scan !== false && place.website && !tables.Photos.some((ph) => !ph.deleted && ph.targetId === place.id && ph.source)) {
        add(place.website.replace('https://', 'https://www.'));
        add(place.website.replace('https://', 'https://www.') + 'galerie');
      }
      if (!rows.length) return ok({ rev, epoch: 'e1', tables: {}, added: 0, found: 2 });
      return written({ Photos: rows }, { added: rows.length, found: rows.length + 3 });
    }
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

const net = { offline: false, refuse: '' };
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
      if (net.offline) return req.abort('internetdisconnected');
      const body = JSON.parse(req.postData() || '{}');
      if (net.refuse === body.action) return json(fail('not_found'));
      const res = api(body.action, body.args || {}, body.token);
      // picture imports take a while on the real server
      return body.action === 'place.importPictures' ? void setTimeout(() => json(res), 1500) : json(res);
    }
    if (url.startsWith('https://photon.komoot.io/')) return json(photon(url));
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


const phone = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.goto(BASE + '#/place/thai-isaan-kitchen', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.action-bar');
await sleep(400);

// sign in
await clickText(phone, '.action', 'Rate');
await phone.waitForSelector('dialog[open] input[type=email]');
await phone.type('dialog[open] input[type=email]', 'ann@x.com');
await phone.click('dialog[open] button[type=submit]');
await phone.waitForSelector('dialog[open] .code-input');
await phone.type('dialog[open] .code-input', '123456');
await sleep(800);
check(!(await phone.$('dialog[open]')), 'signed in');

// 1. offline: rate and comment
net.offline = true;
const before = state.calls.length;
await clickText(phone, '.action', 'Rate');
await phone.waitForSelector('dialog[open] .star-input');
await phone.click('dialog[open] .rating-main .star-input button:nth-child(4)');
await clickText(phone, 'dialog[open] .btn-primary', 'Save');
await sleep(700);
check((await text(phone, '.notice-toast')) === 'No connection – saved on this device and sent automatically.', 'queued rating → notice');
check((await texts(phone, '.action-bar .action span'))[0] === 'You: 4 ★', 'the rating shows at once');
check((await text(phone, '.toast-outbox')) === '1 change waiting', 'pill: 1 change waiting');
await clickText(phone, '.action', 'Comment');
await sleep(200);
await phone.type('.composer textarea', 'Typed in the basement – no signal.');
await phone.click('.composer button[type=submit]');
await sleep(500);
check((await texts(phone, '.comment-text'))[0] === 'Typed in the basement – no signal.', 'the comment shows at once');
check((await text(phone, '.comment.is-pending .comment-meta, .comment.is-pending')).includes('Waiting for a connection'), 'marked as waiting for a connection');
check((await text(phone, '.toast-outbox')) === '2 changes waiting', 'pill: 2 changes waiting');
check(state.calls.slice(before).every((c) => c.action === 'sync' || c.action === 'auth.request'), 'nothing reached the server');
await phone.screenshot({ path: `${OUT}/o1-waiting.png` });

// 2. a reload while still offline keeps both
await phone.reload({ waitUntil: 'domcontentloaded' });
await phone.waitForSelector('.action-bar');
await sleep(1500);
check((await texts(phone, '.comment-text'))[0] === 'Typed in the basement – no signal.', 'after a reload the waiting comment is still there');
check((await texts(phone, '.action-bar .action span'))[0] === 'You: 4 ★', 'and the rating');
check((await text(phone, '.toast-outbox')) === '2 changes waiting', 'pill after the reload');
await phone.click('.toast-outbox');
await phone.waitForSelector('dialog[open] .outbox-item');
const labels = await texts(phone, 'dialog[open] .outbox-item strong');
check(labels.length === 2 && labels[0] === 'Rating: Thai Isaan Kitchen' && labels[1].startsWith('Comment: Typed in the basement'), `the list names both (${labels.join(' / ')})`);
await phone.screenshot({ path: `${OUT}/o2-outbox.png` });

// 3. back online: sent in order, the pill goes away
net.offline = false;
const mark = state.calls.length;
await clickText(phone, 'dialog[open] .btn-primary', 'Send now');
await sleep(1200);
const sent = state.calls.slice(mark).map((c) => c.action).filter((a) => a !== 'sync');
check(sent.join() === 'rating.set,comment.create', `sent in order (${sent.join()})`);
check(last('comment.create').args.text === 'Typed in the basement – no signal.', 'with the text');
check(!(await phone.$('.toast-outbox')), 'pill gone');
check(!(await phone.$('.comment.is-pending')), 'nothing waiting on screen');
await phone.keyboard.press('Escape');

// 4. the online event sends on its own
net.offline = true;
await clickText(phone, '.action', 'Comment');
await sleep(200);
await phone.type('.composer textarea', 'Second try.');
await phone.click('.composer button[type=submit]');
await sleep(500);
check((await text(phone, '.toast-outbox')) === '1 change waiting', 'queued again');
net.offline = false;
await phone.evaluate(() => window.dispatchEvent(new Event('online')));
await sleep(1200);
check(last('comment.create').args.text === 'Second try.' && !(await phone.$('.toast-outbox')), 'the "online" event sends it');

// 5. the server refuses a waiting change: undone and listed with its text
net.offline = true;
await clickText(phone, '.action', 'Comment');
await sleep(200);
await phone.type('.composer textarea', 'This one will be refused.');
await phone.click('.composer button[type=submit]');
await sleep(500);
net.offline = false;
net.refuse = 'comment.create';
await phone.evaluate(() => window.dispatchEvent(new Event('online')));
await sleep(1200);
check(!(await texts(phone, '.comment-text')).includes('This one will be refused.'), 'a refused comment is taken off the screen');
check((await text(phone, '.toast-outbox')) === "1 change couldn't be sent", 'pill: couldn’t be sent');
await phone.click('.toast-outbox');
await phone.waitForSelector('dialog[open] .outbox-item.is-failed');
check((await text(phone, 'dialog[open] .outbox-text')) === 'This one will be refused.', 'its text is kept to copy');
await phone.screenshot({ path: `${OUT}/o3-refused.png` });
await clickText(phone, 'dialog[open] .outbox-item .link-btn', 'Remove');
await sleep(300);
check(!(await phone.$('dialog[open] .outbox-item')) && (await text(phone, 'dialog[open] .sheet-body')).includes('Everything is sent.'), 'removed from the list');
await phone.keyboard.press('Escape');
check(!(await phone.$('.toast-outbox')), 'no pill');
net.refuse = '';

// 6. signing out with a waiting change asks first and drops it
net.offline = true;
await clickText(phone, '.action', 'Save');
await sleep(500);
check((await text(phone, '.toast-outbox')) === '1 change waiting', 'a save waits');
net.offline = false;
let asked = '';
phone.removeAllListeners('dialog');
phone.on('dialog', (d) => {
  asked += d.message() + '\n';
  void d.accept();
});
await phone.goto(BASE + '#/me', { waitUntil: 'networkidle2' });
await sleep(400);
const signOutBtn = await phone.evaluateHandle(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Sign out'));
net.offline = true; // keep it waiting until the sign-out
await signOutBtn.click();
await sleep(600);
check(asked.includes("1 change hasn't been sent yet and will be lost. Sign out anyway?"), 'sign-out warns about the waiting change');
check(await phone.evaluate(async () => !(await new Promise((res) => {
  const r = indexedDB.open('moleats');
  r.onsuccess = () => r.result.transaction('kv').objectStore('kv').get('outbox').onsuccess = (e) => res(e.target.result);
}))), 'and the queue is gone from the device');
net.offline = false;

const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
const errors = logs.filter((l) => l.startsWith('[pageerror]'));
check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' / ')}` : ''}`);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
