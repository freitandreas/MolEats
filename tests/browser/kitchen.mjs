// Browser check of Phase 6 against a mocked Apps Script API: privacy banner and note, "What can I cook",
// week plan, shopping list, devices, the encrypted sync between two devices of one account (two isolated
// browser contexts), the question about keeping changes for offline devices, and feedback (member + admin).
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-kitchen`;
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
const [TOFU, SOY, SPRING, EGG, SPINACH, SALT] = ['Tofu, firm', 'Soy sauce', 'Spring onion', 'Egg', 'Spinach', 'Salt'].map(fid);

const tables = JSON.parse(JSON.stringify(snapshot.tables));
for (const t of ['Users', 'Ratings', 'Comments', 'Photos', 'History', 'Recipes', 'RecipeVersions', 'CustomFoods']) tables[t] ??= [];
tables.Users.push({ id: 'u1', rev: 1, name: 'Ann Berg', role: 'member' }, { id: 'u2', rev: 1, name: 'Bob Kim', role: 'member' });
const recipe = (id, en, de, items, servings = 2) => {
  tables.Recipes.push({ id, rev: 2, title: { en, de }, lang: 'en', course: 'main', servings, version: 1, createdAt: '2026-12-01T10:00:00Z', createdBy: 'u2' });
  tables.RecipeVersions.push({ id: 'v' + id, rev: 2, recipeId: id, version: 1, data: { servings, groups: [{ items }], steps: [{ en: 'Cook.' }] }, createdAt: '2026-12-01T10:00:00Z', createdBy: 'u2' });
};
recipe('tofu-bowl', 'Tofu bowl', 'Tofu-Bowl', [
  { name: { en: 'Tofu', de: 'Tofu' }, amount: 400, unit: 'g', food: TOFU },
  { name: { en: 'Rice', de: 'Reis' }, amount: 150, unit: 'g' },
  { name: { en: 'Soy sauce', de: 'Sojasauce' }, amount: 2, unit: 'tbsp', food: SOY },
  { name: { en: 'Spring onions', de: 'Frühlingszwiebeln' }, amount: 2, food: SPRING },
]);
recipe('omelette', 'Spinach omelette', 'Spinat-Omelett', [
  { name: { en: 'Eggs', de: 'Eier' }, amount: 4, food: EGG },
  { name: { en: 'Spinach', de: 'Spinat' }, amount: 100, unit: 'g', food: SPINACH },
  { name: { en: 'Salt', de: 'Salz' }, food: SALT },
]);

tables.Recipes.push({ id: 'dal', rev: 2, title: { en: 'Red lentil dal', de: 'Rotes Linsen-Dal' }, lang: 'en', course: 'main', servings: 2, version: 1, createdAt: '2026-12-01T10:00:00Z', createdBy: 'u2' });
tables.RecipeVersions.push({ id: 'vdal', rev: 2, recipeId: 'dal', version: 1, createdAt: '2026-12-01T10:00:00Z', createdBy: 'u2', data: { servings: 2, groups: [{ items: [
  { name: { en: 'Red lentils', de: 'Rote Linsen' }, amount: 200, unit: 'g' },
  { name: { en: 'Onion', de: 'Zwiebel' }, amount: 1 },
  { name: { en: 'Olive oil', de: 'Olivenöl' }, amount: 2, unit: 'tbsp' },
  { name: { en: 'Coconut milk', de: 'Kokosmilch' }, amount: 400, unit: 'ml' },
] }], steps: [
  { en: 'Chop the onion and fry it in the oil for 5–7 minutes.', de: 'Die Zwiebel hacken und im Öl 5–7 Minuten anbraten.' },
  { en: 'Add the lentils and the coconut milk and simmer for 2 seconds.', de: 'Linsen und Kokosmilch dazugeben und 2 Sekunden köcheln.' },
  { en: 'Season and serve.', de: 'Abschmecken und servieren.' },
] } });
const rev = Math.max(snapshot.rev || 1, 2);
const state = { calls: [], tokens: 0, sessions: new Map(), relay: new Map(), offline: new Set(), feedback: [] };
const ok = (data) => ({ ok: true, v: 1, data });
const fail = (code, data) => ({ ok: false, v: 1, error: { code, message: code, data } });
const hex = (n) => n.toString(16).repeat(15).slice(0, 15);
const views = (sid) =>
  [...state.sessions.values()].map((d) => ({
    id: d.id,
    name: d.name,
    createdAt: d.createdAt,
    lastSeen: new Date(d.lastCall).toISOString(),
    online: !state.offline.has(d.id) && Date.now() - d.lastCall < 300000,
    ...(d.key ? { key: d.key } : {}),
    ...(d.id === sid ? { current: true } : {}),
  }));

function api(action, args, token) {
  state.calls.push({ action, args, token });
  const sid = token ? token.split('.')[0] : '';
  const s = state.sessions.get(sid);
  if (s) s.lastCall = Date.now();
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
      const n = ++state.tokens;
      const id = 's' + hex(n);
      const admin = args.email === 'admin@x.com';
      const me = { id: admin ? 'u0' : 'u1', rev: 5, email: args.email, name: admin ? 'Admin' : 'Ann Berg', role: admin ? 'admin' : 'member', status: 'active', lang: 'en', avatarPhotoId: '', avatar: null, saved: [] };
      state.sessions.set(id, { id, me, name: '', key: '', createdAt: new Date().toISOString(), lastCall: Date.now() });
      return ok({ token: `${id}.${'ab'.repeat(32)}.${'Q'.repeat(22)}`, me });
    }
    case 'auth.signOut':
      state.sessions.delete(sid);
      return ok({ signedOut: true });
    case 'device.list':
      return ok({ devices: views(sid).filter((d) => state.sessions.get(d.id).me.id === s.me.id) });
    case 'device.update': {
      const target = state.sessions.get(args.id ?? sid);
      if (!target || target.me.id !== s.me.id) return fail('not_found');
      if (args.key !== undefined) {
        if (target.id !== sid) return fail('forbidden');
        if (args.key !== null && !/^[A-Za-z0-9_-]{87}$/.test(args.key)) return fail('invalid_input');
        target.key = args.key ?? '';
      }
      if (args.name !== undefined) target.name = args.name;
      return ok({ devices: views(sid).filter((d) => state.sessions.get(d.id).me.id === s.me.id) });
    }
    case 'device.signOut':
      state.sessions.delete(args.id);
      return ok({ devices: views(sid).filter((d) => state.sessions.get(d.id).me.id === s.me.id) });
    case 'relay.sync': {
      const mine = (d) => state.sessions.get(d.id)?.me.id === s.me.id;
      const sent = (args.send ?? []).map((m) => {
        if (!state.sessions.has(m.to) || m.to === sid) return { to: m.to, status: 'unknown' };
        state.relay.set(`${m.to}:${sid}`, { data: m.data, at: Date.now(), keep: !!m.keep });
        return { to: m.to, status: m.keep ? 'kept' : 'cached' };
      });
      const messages = [];
      for (const [k, v] of state.relay) {
        const [to, from] = k.split(':');
        if (to === sid && v.at > (args.since?.[from] ?? 0)) messages.push({ from, data: v.data, at: v.at });
      }
      return ok({ messages, sent, devices: views(sid).filter(mine) });
    }
    case 'feedback.send':
      state.feedback.push({ ...args, id: 'fb' + args.clientId.slice(0, 16), name: s.me.name, status: 'new', createdAt: new Date().toISOString() });
      return ok({ sent: true });
    case 'admin.feedback':
      return s.me.role === 'admin' ? ok({ feedback: [...state.feedback].reverse() }) : fail('forbidden');
    case 'admin.feedbackStatus': {
      const f = state.feedback.find((x) => x.id === args.id);
      if (f) f.status = args.status;
      return ok({ id: args.id, status: args.status });
    }
    case 'admin.users':
      return ok({ users: [] });
    default:
      return fail('unknown_action');
  }
}

const logs = [];
async function newPage(context, viewport) {
  const page = await context.newPage();
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(() => localStorage.setItem('moleats.tour', 'declined')); // tour: see tour.mjs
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
const hash = (page) => page.evaluate(() => location.hash);
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const last = (action, pred = () => true) => [...state.calls].reverse().find((c) => c.action === action && pred(c));
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(150);
  }
  return false;
};
async function signIn(page, email) {
  await page.click('.topbar button[aria-label="Sign in"]');
  await page.waitForSelector('dialog[open] input[type=email]');
  await page.type('dialog[open] input[type=email]', email);
  await page.click('dialog[open] button[type=submit]');
  await page.waitForSelector('dialog[open] .code-input');
  await page.type('dialog[open] .code-input', '123456');
  await page.waitForSelector('.account-btn');
}
const shopNames = (page) => texts(page, '.shop-list:not(.is-done) .what');

check(!!(TOFU && SOY && SPRING && EGG && SPINACH && SALT), 'catalog has the test foods');
const ctxA = browser.defaultBrowserContext();
await ctxA.overridePermissions(new URL(BASE).origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const phone = await newPage(ctxA, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

// 1. the privacy banner and note
await phone.goto(BASE + '#/recipes', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.recipe-card');
check(((await text(phone, '.privacy-banner p')) || '').startsWith('No tracking, no ads'), 'privacy banner on the first visit');
await phone.click('.privacy-banner a');
await phone.waitForSelector('.privacy-page h1');
check((await hash(phone)) === '#/privacy' && (await text(phone, '.privacy-page h1')) === 'Privacy', 'privacy note page');
const privacy = await text(phone, '.privacy-page');
check(['Google Sheet', 'encrypted', 'GitHub Pages', 'OpenStreetMap', 'sends nothing to an AI service', 'no tracking'].every((w) => privacy.toLowerCase().includes(w.toLowerCase())), 'the note covers device, sheet, sync and services');
check(!privacy.includes('@'), 'no email address in the note');
await phone.screenshot({ path: `${OUT}/k1-privacy.png` });
await phone.click('.privacy-banner .btn');
check(!(await phone.$('.privacy-banner')), 'OK closes the banner');
await phone.goto(BASE + '#/recipes', { waitUntil: 'networkidle2' });
await phone.reload({ waitUntil: 'networkidle2' });
await phone.waitForSelector('.recipe-card');
check(!(await phone.$('.privacy-banner')), 'banner stays closed after a reload');
await phone.click('.topbar button[aria-label="Settings and info"]');
await phone.waitForSelector('dialog[open] .more-links');
check((await texts(phone, 'dialog[open] .more-links .btn')).join('|') === 'Send feedback|App tour|Privacy', 'More sheet: feedback, app tour and privacy');
await phone.keyboard.press('Escape');

// 2. tabs and "What can I cook?"
check((await texts(phone, '.recipe-tabs a')).join('|') === 'Recipes|Cook|Plan|Shopping|Prices', 'recipe section tabs');
check((await phone.$$eval('.recipe-tabs a', (as) => as.map((a) => a.title))).join('|') === 'Recipes|What can I cook?|Week plan|Shopping list|Grocery prices', 'full names as titles');
check(await phone.$eval('.recipe-tabs', (n) => n.scrollWidth <= n.clientWidth + 1), 'all five tabs fit on the phone');
await clickText(phone, '.recipe-tabs a', 'Cook');
await phone.waitForSelector('.cook-page');
check((await hash(phone)) === '#/recipes/cook', 'cook route');
check(((await text(phone, '.kitchen-note')) || '').startsWith('Only on this device'), 'not signed in: only on this device');
const chips = await texts(phone, '.cook-aisles .chip');
check(['Tofu', 'Rice', 'Soy sauce', 'Spring onions', 'Eggs', 'Spinach'].every((c) => chips.includes(c)) && !chips.includes('Salt'), `ingredients of the recipes, basics hidden (${chips.join(', ')})`);
check(((await text(phone, '.cook-page')) || '').includes('Pick a few ingredients first.'), 'hint before picking');
check((await text(phone, '.cook-picker-head strong')) === 'Tap what you have at home', 'picker says what to do');
check((await texts(phone, '.cook-aisles .aisle-head')).length >= 2, 'ingredients grouped by aisle');
for (const c of ['Tofu', 'Rice', 'Soy sauce']) await clickText(phone, '.cook-aisles .chip', c);
await sleep(100);
check((await texts(phone, '.cook-aisles .chip.active')).sort().join('|') === 'Rice|Soy sauce|Tofu', 'picked ingredients marked');
check((await text(phone, '.cook-picker-head strong')) === '3 at home', 'count of what is at home');
check((await texts(phone, '.cook-group .sub-head')).join('|') === '1 ingredient missing|2 ingredients missing', 'results grouped by missing count');
check((await texts(phone, '.cook-group .card-title')).join('|') === 'Tofu bowl|Spinach omelette', 'fewest missing first');
check(((await text(phone, '.cook-foot-row')) || '').startsWith('Missing: Spring onions'), 'missing ingredients named');
await clickText(phone, '.segmented-sm button', '1');
await sleep(50);
check((await texts(phone, '.cook-group .card-title')).join('|') === 'Tofu bowl', 'at most 1 missing');
await clickText(phone, '.cook-foot .btn', 'Add to list');
await sleep(100);
check(((await text(phone, '.cook-foot')) || '').includes('On the list'), 'missing ingredient put on the shopping list');
check((await text(phone, '.recipe-tabs .tab-count')) === '1', 'shopping tab counts open items');
await fill(phone, '.cook-page input[type=search]', 'yuzu');
await sleep(400);
await clickText(phone, '.cook-page .chip-add', 'Add “yuzu”');
await fill(phone, '.cook-page input[type=search]', '');
await sleep(50);
check((await text(phone, '.cook-picker-head strong')) === '4 at home', 'own ingredient added');
await clickText(phone, '.ideas .btn', 'Copy prompt');
await sleep(200);
const prompt = await phone.evaluate(() => navigator.clipboard.readText());
check(prompt.startsWith('I have these ingredients at home: Rice, Soy sauce, Tofu, yuzu.') && prompt.includes('Answer in English.'), 'ideas prompt copied');
check((await overflowX(phone)) <= 0, 'cook page fits the phone');
await phone.screenshot({ path: `${OUT}/k2-cook.png`, fullPage: true });

// 3. from a recipe: plan it and put it on the list
await phone.goto(BASE + '#/recipe/omelette', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.kitchen-actions');
await clickText(phone, '.kitchen-actions .btn', 'Plan');
await phone.waitForSelector('dialog[open] .plan-form');
check(((await text(phone, 'dialog[open] .sheet-head h2')) || '') === 'Plan “Spinach omelette”', 'plan sheet for the recipe');
await clickText(phone, 'dialog[open] .segmented button', 'Dinner');
await clickText(phone, 'dialog[open] .btn-primary', 'Add to plan');
await sleep(150);
await clickText(phone, '.kitchen-actions .btn', 'Add to shopping list');
await phone.waitForSelector('dialog[open] .shop-preview');
const preview = await phone.$$eval('dialog[open] .shop-preview li', (lis) => lis.map((li) => [li.querySelector('.what').textContent, li.querySelector('input').checked, li.querySelector('.chip')?.textContent ?? '']));
check(JSON.stringify(preview) === JSON.stringify([['Eggs', true, ''], ['Spinach', true, ''], ['Salt', false, 'at home']]), `preview: salt is at home (${JSON.stringify(preview)})`);
await clickText(phone, 'dialog[open] .btn-primary', 'Add 2 items');
await sleep(150);

// 4. the week plan
await phone.goto(BASE + '#/recipes/plan', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.week');
check((await phone.$$('.week .day')).length === 7, 'seven days');
check((await text(phone, '.day.is-today .meal .slot')) === 'Dinner' && (await text(phone, '.day.is-today .meal-title')) === 'Spinach omelette', 'planned meal today');
await phone.click('.day.is-today .meal .stepper button[aria-label="More servings"]');
await sleep(50);
check((await text(phone, '.day.is-today .meal .stepper span')) === '3', 'servings changed');
await phone.$$eval('.day.is-today .day-head .btn', (b) => b[0].click());
await phone.waitForSelector('dialog[open] .plan-form');
await fill(phone, 'dialog[open] input[type=text]', 'Pizza with friends');
await clickText(phone, 'dialog[open] .segmented button', 'Lunch');
await clickText(phone, 'dialog[open] .btn-primary', 'Add to plan');
await sleep(150);
check((await texts(phone, '.day.is-today .meal-title')).join('|') === 'Pizza with friends|Spinach omelette', 'free-text meal, sorted by meal');
await phone.waitForSelector('.week-nutrition .kcal-day');
await sleep(300);
const wn = await text(phone, '.week-nutrition');
check(/Nutrition this week/.test(wn) && /Counted: 1 of 2 planned meals, on 1 days\. 1 are free text/.test(wn), `week nutrition counts the omelette, not the pizza (${wn.slice(0, 40)}…)`);
check((await phone.$$('.week-nutrition .kcal-day:not(.is-empty)')).length === 1 && (await phone.$$('.week-nutrition .kcal-day')).length === 7, 'one bar of seven days');
const detail = await text(phone, '.kcal-detail');
check(/\d+ kcal · Protein \d/.test(detail), `today’s numbers (${detail})`);
check((await texts(phone, '.week-nutrition tbody th')).slice(0, 2).join('|') === 'Energy|Protein', 'daily averages table');
await phone.evaluate(() => document.querySelector('.week-nutrition').scrollIntoView());
await phone.screenshot({ path: `${OUT}/k4b-week-nutrition.png` });
const range = await text(phone, '.week-nav strong');
await phone.click('.week-nav .flip');
await sleep(50);
check((await text(phone, '.week-nav strong')) !== range && !(await phone.$('.day.is-today')), 'next week');
await clickText(phone, '.week-nav .link-btn', 'This week');
await sleep(50);
check((await text(phone, '.week-nav strong')) === range, 'back to this week');
await clickText(phone, '.plan-page .btn-primary', 'Week to shopping list');
await phone.waitForSelector('dialog[open] .shop-preview');
const weekPreview = await phone.$$eval('dialog[open] .shop-preview li', (lis) => lis.map((li) => `${li.querySelector('.amount').textContent}|${li.querySelector('.what').textContent}|${li.querySelector('input').checked}|${li.querySelector('.chip')?.textContent ?? ''}`));
check(weekPreview.some((l) => /^6\|Eggs\|false\|on the list$/.test(l)), `week preview: scaled and already on the list (${weekPreview.join(' / ')})`);
await phone.keyboard.press('Escape');
check((await overflowX(phone)) <= 0, 'plan page fits the phone');
await phone.screenshot({ path: `${OUT}/k3-plan.png`, fullPage: true });

// 5. the shopping list
await clickText(phone, '.recipe-tabs a', 'Shopping');
await phone.waitForSelector('.shopping-page');
check((await shopNames(phone)).join('|') === 'Eggs|Spinach|Spring onions', `list sorted by name (${(await shopNames(phone)).join('|')})`);
await fill(phone, '.shop-add input', '2 kg Kartoffeln');
await phone.click('.shop-add button[type=submit]');
await sleep(100);
check((await shopNames(phone))[1] === 'Kartoffeln' && (await texts(phone, '.shop-row .amount'))[1] === '2 kg', 'typed item with amount');
await phone.$$eval('.shop-row', (rows) => rows.find((r) => r.textContent.includes('Eggs')).querySelector('input').click());
await sleep(100);
check(((await text(phone, '.shopping-page .detail-section h2')) || '') === 'In the cart (1)', 'ticked item in the cart');
await clickText(phone, '.shop-tools .btn', 'Copy list');
await sleep(150);
check((await phone.evaluate(() => navigator.clipboard.readText())) === '☐ 2 kg Kartoffeln\n☐ 100 g Spinach\n☐ 2 Spring onions', 'list copied as text');
await clickText(phone, '.shopping-page .link-btn', 'Remove these');
await sleep(50);
check(!(await phone.$('.shop-list.is-done')), 'cart cleared');
check((await overflowX(phone)) <= 0, 'shopping page fits the phone');
await phone.screenshot({ path: `${OUT}/k4-shopping.png`, fullPage: true });

// 6. sign in: this device registers a key and a name
await signIn(phone, 'ann@x.com');
const sidA = 's' + hex(1);
check(await waitFor(() => state.sessions.get(sidA)?.key), 'device registered its public key');
const regA = last('device.update');
check(/^[A-Za-z0-9_-]{87}$/.test(regA.args.key) && regA.args.name === 'Chrome · Linux', `key and default name (${regA.args.name})`);
await phone.goto(BASE + '#/me', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.device-row');
check((await texts(phone, '.device-row strong')).join('|') === 'Chrome · LinuxThis device', 'device list: this device');
check(((await text(phone, '.devices')) || '').includes('You are signed in only on this device.'), 'only this device');

// 7. a second device of the same account
const ctxB = await browser.createBrowserContext();
const laptop = await newPage(ctxB, { width: 1280, height: 800 });
await laptop.goto(BASE + '#/recipes/shopping', { waitUntil: 'networkidle2' });
await laptop.waitForSelector('.shopping-page');
check(!!(await laptop.$('.privacy-banner')), 'the other device shows the banner too (own storage)');
await laptop.click('.privacy-banner .btn');
check((await laptop.$$('.shop-row')).length === 0, 'its list starts empty');
await signIn(laptop, 'ann@x.com');
const sidB = 's' + hex(2);
check(await waitFor(() => state.sessions.get(sidB)?.key), 'second device registered');
await phone.click('.devices .sync-line .icon-btn'); // phone: sync now
check(await waitFor(() => [...state.relay.keys()].includes(`${sidB}:${sidA}`)), 'phone sent its state to the laptop');
const sealed = state.relay.get(`${sidB}:${sidA}`).data;
check(/^1\.z\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(sealed) && !/Kartoffeln|Spinach/.test(Buffer.from(sealed.split('.')[3], 'base64url').toString('latin1')), 'the server only sees ciphertext');
await laptop.goto(BASE + '#/me', { waitUntil: 'networkidle2' });
await laptop.waitForSelector('.device-row');
await laptop.click('.devices .sync-line .icon-btn');
await sleep(300);
await laptop.goto(BASE + '#/recipes/shopping', { waitUntil: 'networkidle2' });
check(await waitFor(async () => (await shopNames(laptop)).join('|') === 'Kartoffeln|Spinach|Spring onions'), `the laptop got the list (${(await shopNames(laptop)).join('|')})`);
await laptop.goto(BASE + '#/recipes/plan', { waitUntil: 'networkidle2' });
check(((await texts(laptop, '.day.is-today .meal-title')) || []).join('|') === 'Pizza with friends|Spinach omelette', 'and the week plan');
check(((await text(laptop, '.kitchen-note')) || '').startsWith('Synced encrypted with 1 other device'), 'sync note on the laptop');

// change on the laptop → phone
await laptop.goto(BASE + '#/recipes/shopping', { waitUntil: 'networkidle2' });
let before = Date.now();
await fill(laptop, '.shop-add input', 'Brot');
await laptop.click('.shop-add button[type=submit]');
check(await waitFor(() => state.relay.get(`${sidA}:${sidB}`)?.at > before), 'laptop sends its change (after a short pause)');
await phone.click('.devices .sync-line .icon-btn');
await sleep(500);
await phone.goto(BASE + '#/recipes/shopping', { waitUntil: 'networkidle2' });
check(await waitFor(async () => (await shopNames(phone)).includes('Brot')), 'phone got the laptop’s item');
// deletion travels too
before = Date.now();
await phone.$$eval('.shop-row', (rows) => rows.find((r) => r.textContent.includes('Brot')).querySelector('.icon-btn').click());
check(await waitFor(() => state.relay.get(`${sidB}:${sidA}`)?.at > before), 'phone sends the deletion');
await laptop.goto(BASE + '#/me', { waitUntil: 'networkidle2' });
await laptop.waitForSelector('.device-row');
await laptop.click('.devices .sync-line .icon-btn');
await sleep(400);
await laptop.goto(BASE + '#/recipes/shopping', { waitUntil: 'networkidle2' });
check(await waitFor(async () => !(await shopNames(laptop)).includes('Brot')), 'deleted on the laptop too');
await laptop.screenshot({ path: `${OUT}/k5-laptop.png` });

// 8. the other device is offline: ask once whether the server may keep the changes
state.offline.add(sidB);
await phone.goto(BASE + '#/me', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.device-row');
await sleep(600);
await phone.goto(BASE + '#/recipes/shopping', { waitUntil: 'networkidle2' });
await fill(phone, '.shop-add input', 'Äpfel');
await phone.click('.shop-add button[type=submit]');
check(await waitFor(() => phone.$('dialog[open] .plain-list')), 'question about offline devices');
check((await text(phone, 'dialog[open] .sheet-head h2')) === 'Keep changes for your offline device?', 'question title');
check(((await text(phone, 'dialog[open] .sheet-body p')) || '').includes('“Chrome · Linux” is not online'), 'names the offline device');
await phone.screenshot({ path: `${OUT}/k6-keep.png` });
await clickText(phone, 'dialog[open] .btn-primary', 'Keep on the server');
check(await waitFor(() => state.relay.get(`${sidB}:${sidA}`)?.keep), 'resent with keep after yes');
check((await phone.evaluate(() => JSON.parse(localStorage.getItem('moleats.deviceSync')).keep)) === 'yes', 'answer remembered');
state.offline.clear();

// 9. devices: rename the laptop, sign it out
await phone.goto(BASE + '#/me', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.device-row');
check((await phone.$$('.device-row')).length === 2, 'two devices listed');
const syncBox = '.devices label.check input[type=checkbox]';
await phone.click(syncBox);
check(await waitFor(() => state.sessions.get(sidA).key === ''), 'sync off: key removed from the server');
await phone.click(syncBox);
check(await waitFor(() => state.sessions.get(sidA).key.length === 87), 'sync on again: key registered again');
await phone.evaluate(() => document.querySelector('.devices').scrollIntoView());
await phone.screenshot({ path: `${OUT}/k8-devices.png` });
await phone.$$eval('.device-row', (rows) => rows[1].querySelector('button[aria-label="Rename"]').click());
await phone.waitForSelector('.device-row input');
await fill(phone, '.device-row input', 'Laptop');
await phone.click('.device-row form button[type=submit]');
await sleep(300);
check(last('device.update').args.id === sidB && last('device.update').args.name === 'Laptop', 'renamed another device');
check((await texts(phone, '.device-row strong'))[1] === 'Laptop', 'new name shown');
await clickText(phone, '.device-row .btn', 'Sign out');
await sleep(300);
check(!state.sessions.has(sidB) && (await phone.$$('.device-row')).length === 1, 'laptop signed out');
await laptop.reload({ waitUntil: 'networkidle2' });
check(await waitFor(async () => !!(await laptop.$('.topbar button[aria-label="Sign in"]'))), 'the laptop is signed out');
await laptop.close();
await ctxB.close();

// 10. feedback
await phone.goto(BASE + '#/recipes/cook', { waitUntil: 'networkidle2' });
await clickText(phone, '.feedback-link .link-btn', 'Feedback on this page');
await phone.waitForSelector('dialog[open] .feedback-form');
check((await phone.$eval('dialog[open] select', (s) => s.value)) === 'cook', 'feedback for this page');
await phone.select('dialog[open] select', 'new');
await clickText(phone, 'dialog[open] .segmented button', 'Idea');
await fill(phone, 'dialog[open] textarea', 'A print view for the shopping list.');
check(!(await phone.$('dialog[open] .star-input')), 'no rating for a new feature idea');
await clickText(phone, 'dialog[open] .btn-primary', 'Send');
await sleep(300);
const fb = last('feedback.send');
check(fb && fb.args.area === 'new' && fb.args.kind === 'idea' && fb.args.text === 'A print view for the shopping list.' && /^[0-9a-f]{32}$/.test(fb.args.clientId), 'feedback sent');
check(!(await phone.$('dialog[open] .feedback-form')), 'sheet closed after sending');
await phone.click('.topbar button[aria-label="Settings and info"]');
await phone.waitForSelector('dialog[open] .more-links');
await clickText(phone, 'dialog[open] .more-links .btn', 'Send feedback');
await phone.waitForSelector('dialog[open] .feedback-form');
await phone.select('dialog[open] select', 'shopping');
await clickText(phone, 'dialog[open] .segmented button', 'Praise');
await fill(phone, 'dialog[open] textarea', 'Love the list!');
await phone.click('dialog[open] .star-input button:nth-child(5)');
await clickText(phone, 'dialog[open] .btn-primary', 'Send');
await sleep(300);
check(last('feedback.send').args.rating === 5 && last('feedback.send').args.kind === 'praise', 'feedback with a rating');

// 11. cooking mode: one step at a time, ingredients per step, timers that ring
await phone.goto(BASE + '#/recipe/dal', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.recipe-page .steps');
await phone.click('.recipe-page .stepper button:last-child'); // 3 servings
await sleep(100);
await clickText(phone, '.recipe-page a.btn', 'Cooking mode');
await phone.waitForSelector('.cook-mode');
await sleep(300);
check(phone.url().endsWith('#/recipe/dal/cook/3'), `the servings come along (${phone.url().split('#')[1]})`);
check((await texts(phone, '.cook-checklist .amount'))[0] === '300 g', 'checklist scaled to 3 servings');
check((await text(phone, '.cook-title small')).startsWith('Get ready'), 'starts with getting ready');
await phone.click('.cook-checklist input');
await clickText(phone, '.cook-foot .btn-primary', 'Start cooking');
await sleep(200);
check((await text(phone, '.cook-title small')).startsWith('Step 1 of 3'), 'step 1 of 3');
check((await text(phone, '.cook-timer-chip')) === '5–7 minutes', 'the duration is a button');
check((await texts(phone, '.cook-uses li')).join('|') === '1½ Onion|3 tbsp Olive oil', `ingredients of this step (${(await texts(phone, '.cook-uses li')).join('|')})`);
await phone.screenshot({ path: `${OUT}/k8-cooking.png` });
await phone.click('.cook-timer-chip');
await sleep(300);
check((await text(phone, '.cook-timer-time')).match(/^4:5\d|^5:00$/), `a 5-minute timer runs (${await text(phone, '.cook-timer-time')})`);
// swipe to the next step
await phone.touchscreen.touchStart(330, 400);
await phone.touchscreen.touchMove(120, 410);
await phone.touchscreen.touchEnd();
await sleep(200);
if (!(await text(phone, '.cook-title small')).startsWith('Step 2')) await phone.keyboard.press('ArrowRight');
check((await text(phone, '.cook-title small')).startsWith('Step 2 of 3'), 'next step');
check((await texts(phone, '.cook-uses li')).join('|') === '300 g Red lentils|600 ml Coconut milk', 'lentils and coconut milk for step 2');
await phone.click('.cook-timer-chip');
await sleep(2800);
check((await texts(phone, '.cook-timer.is-done .cook-timer-time')).includes("Time's up!"), 'the short timer rang');
check((await phone.$$('.cook-timer')).length === 2, 'the first timer keeps running on the other step');
await phone.screenshot({ path: `${OUT}/k9-timer-done.png` });
await phone.reload({ waitUntil: 'networkidle2' });
await phone.waitForSelector('.cook-mode');
await sleep(300);
check((await text(phone, '.cook-title small')).startsWith('Step 2 of 3') && (await phone.$$('.cook-timer')).length === 2, 'step and timers survive a reload');
await phone.click('.cook-timer:not(.is-done) .cook-timer-step');
await sleep(200);
check((await text(phone, '.cook-title small')).startsWith('Step 1'), 'a timer leads back to its step');
await phone.keyboard.press('ArrowRight');
await phone.keyboard.press('ArrowRight');
await sleep(200);
await clickText(phone, '.cook-foot .btn-primary', 'Done');
await sleep(400);
check(phone.url().endsWith('#/recipe/dal') && !(await phone.$('.cook-mode')), `done → back to the recipe (${phone.url().split('#')[1]}, ${await text(phone, '.cook-title small')})`);

// admin reads it
const ctxC = await browser.createBrowserContext();
const desk = await newPage(ctxC, { width: 1280, height: 800 });
await desk.goto(BASE + '#/recipes', { waitUntil: 'networkidle2' });
await desk.click('.privacy-banner .btn');
await signIn(desk, 'admin@x.com');
await desk.goto(BASE + '#/admin', { waitUntil: 'networkidle2' });
await desk.waitForSelector('.feedback-item');
check((await texts(desk, '.admin-feedback h2'))[0] === 'Feedback (2)', 'admin sees two new');
check((await texts(desk, '.feedback-text')).join('|') === 'Love the list!|A print view for the shopping list.', 'newest first');
const meta = (await texts(desk, '.feedback-item:first-child .feedback-meta > *')).join(' | ');
check(meta.startsWith('Praise | Shopping list | ★ 5 | Ann Berg ·'), `feedback meta (${meta})`);
await clickText(desk, '.feedback-item .btn', 'Mark done');
await sleep(200);
check(last('admin.feedbackStatus').args.status === 'done' && (await desk.$$('.feedback-item')).length === 1, 'marked done, hidden from new');
await desk.screenshot({ path: `${OUT}/k7-admin.png` });
await ctxC.close();

const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
const errors = logs.filter((l) => l.startsWith('[pageerror]') || (l.startsWith('[error]') && !l.includes('favicon') && !l.includes('401')));
check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' / ')}` : ''}`);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
