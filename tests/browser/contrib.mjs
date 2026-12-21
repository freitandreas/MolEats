// Browser check of the Phase 3 contribution UI against a mocked Apps Script API, Photon and Nominatim.
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-contrib`;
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
await sleep(500);

// 1. visitor: everything visible, tapping asks to sign in
check((await texts(phone, '.action-bar .action span')).join('|') === 'Rate|Comment|Photo|Save|Edit', 'action bar for visitors');
check((await texts(phone, '.rating-list strong')).includes('Bob Kim'), "members' ratings are listed");
check((await text(phone, '.comment-text')) === 'Best larb in town!\nTry the som tam.'.replace('\n', '\n'), 'existing comment shown with line break');
check((await text(phone, '.detail-foot span')) === 'From the starting list', 'footer: from the starting list');
await phone.screenshot({ path: `${OUT}/c1-visitor.png`, fullPage: true });
await clickText(phone, '.action', 'Rate');
await phone.waitForSelector('dialog[open] input[type=email]');
check((await text(phone, 'dialog[open] .muted')) === 'Sign in to rate this restaurant.', 'rate → sign-in with reason');

// 2. sign in
await phone.type('dialog[open] input[type=email]', 'ann@x.com');
await phone.click('dialog[open] button[type=submit]');
await phone.waitForSelector('dialog[open] .code-input');
await phone.type('dialog[open] .code-input', '123456');
await sleep(800);
check(!(await phone.$('dialog[open]')), 'signed in');

// 3. rate with details
await clickText(phone, '.action', 'Rate');
await phone.waitForSelector('dialog[open] .star-input');
await phone.click('dialog[open] .rating-main .star-input button:nth-child(4)');
await clickText(phone, 'dialog[open] .link-btn', 'Rate in more detail');
await sleep(100);
const rows = await phone.$$('dialog[open] .rating-row:not(.rating-main)');
await (await rows[0].$('button:nth-child(5)')).click(); // food 5
await (await rows[4].$('button:nth-child(3)')).click(); // vegan 3
await (await rows[4].$('button:nth-child(3)')).click(); // tap again: cleared
await (await rows[4].$('button:nth-child(4)')).click(); // vegan 4
await phone.screenshot({ path: `${OUT}/c2-rating.png` });
await clickText(phone, 'dialog[open] .btn-primary', 'Save');
await sleep(600);
const rs = last('rating.set');
check(rs && rs.args.overall === 4 && rs.args.details.food === 5 && rs.args.diets.vegan === 4 && Object.keys(rs.args.diets).length === 1, `rating.set sent ${JSON.stringify(rs?.args)}`);
check((await texts(phone, '.action-bar .action span'))[0] === 'You: 4 ★', 'action bar shows own rating');
check((await texts(phone, '.rating-list strong'))[0] === 'You', 'own rating listed first');
check((await text(phone, '.rating-big')) === '4.5', 'average updated to 4.5');

// 4. comment with a photo
await clickText(phone, '.action', 'Comment');
await sleep(500);
check(await phone.evaluate(() => document.activeElement?.tagName === 'TEXTAREA'), '"Comment" focuses the comment box');
await phone.type('.composer textarea', 'Went there yesterday – great!');
const attach = await phone.$('.composer input[type=file]');
await attach.uploadFile(`${ROOT}/public/icon-512.png`);
await sleep(200);
check((await phone.$$('.composer-files img')).length === 1, 'attached photo previewed');
await phone.click('.composer button[type=submit]');
await sleep(1500);
const cc = last('comment.create');
const ccId = 'c' + cc.args.clientId.slice(0, 16);
check(cc && cc.args.text === 'Went there yesterday – great!', 'comment.create sent');
check(state.images.some((i) => i.target === `comment:${ccId}` && i.head === '/9j/'), `comment photo uploaded as JPEG to the new comment (${JSON.stringify(state.images)})`);
check((await texts(phone, '.comment-text'))[0] === 'Went there yesterday – great!', 'new comment on top');
check((await phone.$$('.thread:first-child .photo-grid-sm img')).length === 1, 'comment photo shown');
check(!(await phone.$('.comment.is-pending')), 'nothing left pending');

// 5. reply to Bob's comment, edit own comment, delete own comment
const bobThread = (await phone.$$('.thread'))[1];
await (await bobThread.$('.comment-actions .link-btn')).click();
await sleep(200);
await phone.type('.composer-reply textarea', 'Agreed!');
await phone.click('.composer-reply button[type=submit]');
await sleep(600);
check(last('comment.create').args.parentId === 'cbob', 'reply sent with parentId');
check((await phone.$$eval('.thread', (ts) => ts[1].querySelectorAll('.replies .comment-text').length)) === 1, 'reply shown under the comment');
await clickText(phone, '.thread:first-child .comment-actions .link-btn', 'Edit');
await sleep(100);
await phone.$eval('.comment-edit textarea', (el) => (el.value = ''));
await phone.type('.comment-edit textarea', 'Went there yesterday – superb!');
await phone.click('.comment-edit button[type=submit]');
await sleep(600);
check(last('comment.update')?.args.text === 'Went there yesterday – superb!', 'comment.update sent');
check((await texts(phone, '.comment-text'))[0] === 'Went there yesterday – superb!', 'edited text shown');
await phone.screenshot({ path: `${OUT}/c3-comments.png`, fullPage: true });

// 6. save + place photos + viewer
await clickText(phone, '.action', 'Save');
await sleep(500);
check(last('save.set')?.args.saved === true && (await texts(phone, '.action-bar .action span'))[3] === 'Saved', 'saved for later');
const placeFile = await phone.$('.action-bar input[type=file]');
await placeFile.uploadFile(`${ROOT}/public/icon-512.png`, `${ROOT}/public/icon-192.png`);
await sleep(2500);
check(state.images.filter((i) => i.target === 'place:thai-isaan-kitchen').length === 2, 'two place photos uploaded one by one');
check((await phone.$$('.photo-grid-md img')).length === 2, 'place photos shown');
check((await text(phone, '.notice-toast')) === '2 photos added', 'upload notice');
await phone.click('.photo-grid-md .photo-thumb');
await phone.waitForSelector('dialog.viewer[open]');
await sleep(200);
await phone.screenshot({ path: `${OUT}/c4-viewer.png` });
await phone.click('dialog.viewer[open] button[aria-label="Delete photo"]');
await sleep(500);
check(!!last('photo.delete') && (await phone.$$('.photo-grid-md img')).length === 1, 'photo deleted from the viewer');

// 7. delete own comment (with its photo)
await clickText(phone, '.thread:first-child .comment-actions .link-btn', 'Delete');
await sleep(500);
check(last('comment.delete')?.args.id === ccId, 'comment.delete sent');
check(!(await texts(phone, '.comment-text')).includes('Went there yesterday – superb!'), 'comment removed');

// 8. edit the place
await clickText(phone, '.action', 'Edit');
await phone.waitForSelector('.editor input');
await sleep(400);
check((await phone.$eval('.editor input', (el) => el.value)) === 'Thai Isaan Kitchen', 'editor filled with the place');
await phone.screenshot({ path: `${OUT}/c5-edit.png`, fullPage: true });
check((await overflowX(phone)) <= 0, 'editor has no horizontal overflow');
await phone.$eval('.editor input', (el) => (el.value = ''));
await phone.type('.editor input', 'Thai Isaan Kitchen Wien');
await clickText(phone, '.editor .chip-btn', '€€€');
await phone.type('.editor input[type=url]', 'https://thai.example/');
await sleep(1200);
check(!state.previews.length, 'no picture lookup while editing');
await phone.click('.editor button[type=submit]');
await sleep(800);
const pu = last('place.update');
check(pu && JSON.stringify(pu.args.changes) === JSON.stringify({ name: 'Thai Isaan Kitchen Wien', website: 'https://thai.example/', priceLevel: 3 }), `place.update sends only changes ${JSON.stringify(pu?.args.changes)}`);
check((await text(phone, '.detail-head h1')) === 'Thai Isaan Kitchen Wien', 'back on the place with the new name');
check((await text(phone, '.history summary')) === '1 edit', 'history lists the edit');
const photosBefore = (await phone.$$('.photo-grid-md img')).length;
await clickText(phone, '.web-picture-btn', 'Find pictures on the website');
await phone.waitForSelector('.web-picture-status', { timeout: 2000 });
check((await text(phone, '.web-picture-status')) === 'Looking for pictures on the website and Wikipedia…', 'searching status while the server works');
await phone.screenshot({ path: `${OUT}/c5b-web-search.png` });
await phone.waitForFunction((n) => document.querySelectorAll('.photo-grid-md img').length > n, { timeout: 5000 }, photosBefore).catch(() => {});
const ip = last('place.importPictures');
check(ip && ip.args.placeId === 'thai-isaan-kitchen' && ip.args.scan === true, `place.importPictures called (${JSON.stringify(ip?.args)})`);
check((await phone.$$('.photo-grid-md img')).length === photosBefore + 2, 'web pictures appear on the place');
check(!!(await phone.$('.detail-hero img')), 'hero picture on top of the place');
check(!(await phone.$('.detail-hero figcaption')), 'a member photo leads, so the hero has no web credit');
await phone.click('.photo-grid-md .photo-thumb:last-of-type');
await phone.waitForSelector('dialog.viewer[open]');
check((await text(phone, 'dialog.viewer[open] .viewer-bar a')) === 'Source: thai.example', 'viewer credits the source');
await phone.click('dialog.viewer[open] button[aria-label="Close"]');
await sleep(300);

// 9. add a restaurant in Lisbon from the search
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await sleep(300);
await phone.click('.list-head .add-btn');
await phone.waitForSelector('.editor input[type=search]');
await phone.type('.editor input[type=search]', 'tas');
await phone.waitForSelector('.osm-result', { timeout: 3000 });
await sleep(200);
const results = await texts(phone, '.osm-result strong');
check(results.join('|') === 'Tasca do Chico|Thai Isaan Kitchen', 'Photon results listed');
check((await text(phone, '.osm-result.is-known .known-badge')) === 'Already in MolEats', 'known place marked "Already in MolEats"');
check(state.osm.some((o) => o.startsWith('/api/?tas|tags=11|lat=')), `Photon called with food tags and location bias ${state.osm[0]}`);
await phone.screenshot({ path: `${OUT}/c6-search.png` });
await phone.click('button.osm-result');
await phone.waitForSelector('.picker-map .leaflet-marker-icon', { timeout: 4000 });
await sleep(400);
check(state.osm.includes('nominatim N555'), 'Nominatim tags fetched');
check((await phone.$eval('.editor select', (el) => el.value)) === 'PT', 'country set to Portugal');
const active = await texts(phone, '.editor .chip-btn.active');
check(active.includes('Portuguese') && active.includes('Cash only'), `cuisine and tags from OSM (${active.join(', ')})`);
check((await phone.$eval('.editor input[type=tel]', (el) => el.value)) === '+351 21 343 1040', 'phone from OSM');
check((await texts(phone, '.editor .chip-btn')).includes('€€'), 'price chips in euro for Portugal');
check(!!(await phone.$('details.ai-panel:not([open])')), 'AI panel offered, closed');
await phone.screenshot({ path: `${OUT}/c7-add-form.png`, fullPage: true });
await phone.click('.editor button[type=submit]');
await sleep(800);
const pc = last('place.create');
check(pc && pc.args.place.country === 'PT' && pc.args.place.osmId === 'N555' && pc.args.place.city === 'Lisboa' && Math.abs(pc.args.place.lat - 38.7223) < 1e-6, `place.create ${JSON.stringify(pc?.args.place)}`);
check((await text(phone, '.detail-head h1')) === 'Tasca do Chico', 'opens the new place');
const tascaPics = last('place.importPictures');
check(tascaPics && tascaPics.args.placeId.startsWith('tasca-do-chico-') && tascaPics.args.scan === true, `pictures looked up for the new place (${JSON.stringify(tascaPics?.args)})`);
await phone.waitForSelector('.photo-grid-md img', { timeout: 4000 }).catch(() => {});
check((await phone.$$('.photo-grid-md img')).length === 2, 'new place shows the web pictures');
check((await text(phone, '.address'))?.endsWith('Lisboa, Portugal'), `address with country: ${await text(phone, '.address')}`);
check((await text(phone, '.detail-foot span'))?.startsWith('Added') && (await text(phone, '.detail-foot span'))?.endsWith('by Ann Berg'), 'footer: added by Ann Berg');
const histLen = await phone.evaluate(() => history.length);

// 10. manual entry with a pin in Porto
await phone.goto(BASE + '#/add', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.editor input[type=search]');
await phone.type('.editor input[type=search]', 'Zé Bota');
await sleep(600);
check((await text(phone, '.editor [role=status]'))?.startsWith('Nothing found'), 'no results message');
await clickText(phone, '.editor .btn', 'Not in the list?');
await phone.waitForSelector('.picker-map');
check((await phone.$eval('.editor input', (el) => el.value)) === 'Zé Bota', 'name taken from the search');
await phone.click('.editor button[type=submit]');
await sleep(200);
check((await text(phone, '.editor .form-error')) === 'Please set the location on the map.', 'pin required');
await sleep(600);
const box = await (await phone.$('.picker-map')).boundingBox();
await phone.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await sleep(700);
check((await phone.$eval('.editor select', (el) => el.value)) === 'PT', 'reverse geocoding filled the country');
const fields = await phone.$$eval('.editor input:not([type=search])', (els) => els.map((e) => e.value));
check(fields.includes('Rua das Flores 12') && fields.includes('Porto'), `reverse geocoding filled the address (${fields.slice(0, 4).join(' / ')})`);
await phone.click('.editor button[type=submit]');
await sleep(800);
check(last('place.create').args.place.city === 'Porto' && (await text(phone, '.detail-head h1')) === 'Zé Bota', 'manual place created');

// 11. duplicate from the server
await phone.goto(BASE + '#/add', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.editor input[type=search]');
await phone.type('.editor input[type=search]', 'tasca');
await phone.waitForSelector('.osm-result.is-known', { timeout: 3000 });
check((await phone.$$('button.osm-result')).length === 0, 'the just-added Tasca is now marked as known too');

// 12. city filter
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await sleep(300);
await phone.click('button[aria-label="Open filters"]');
await phone.waitForSelector('dialog[open] .chip-btn');
const chips = await texts(phone, 'dialog[open] .chip-btn');
check(chips.some((c) => c.startsWith('Lisboa')) && chips.some((c) => c.startsWith('Porto')) && chips.some((c) => c.startsWith('Wien')), `city chips (${chips.filter((c) => /Lisboa|Porto|Wien/.test(c)).join(', ')})`);
await phone.screenshot({ path: `${OUT}/c8-filters.png` });
await clickText(phone, 'dialog[open] .chip-btn', 'Lisboa');
await clickText(phone, 'dialog[open] .btn-primary', 'Show');
await sleep(300);
check((await texts(phone, '.card-title')).join('|') === 'Tasca do Chico', 'only Lisbon places listed');
check((await text(phone, '.card .card-meta')) !== null, 'card meta present');
await phone.screenshot({ path: `${OUT}/c9-list-lisbon.png` });

// 13. desktop place page
const desk = await newPage({ width: 1280, height: 860 });
await desk.goto(BASE + '#/place/thai-isaan-kitchen', { waitUntil: 'networkidle2' });
await desk.waitForSelector('.action-bar');
await sleep(800);
await desk.screenshot({ path: `${OUT}/c10-desktop.png` });

console.log('\nAPI calls:', state.calls.map((c) => `${c.action}${c.token ? '*' : ''}`).join(' '));
console.log('OSM:', state.osm.join(' · '));
const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
console.log('--- console');
console.log(logs.filter((l) => !l.includes('[vite-plugin-pwa]')).join('\n') || '(none)');
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
await browser.close();
