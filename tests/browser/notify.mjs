// Browser check of the notification centre against a mocked Apps Script API: the bell and its count,
// the list (for you / in the group), marking as seen (also when the device is offline), the email
// settings in the profile and the members-only tour step.
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-notify`;
rmSync(profileDir, { recursive: true, force: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/snap/bin/chromium',
  headless: true,
  userDataDir: profileDir,
  args: ['--no-first-run', '--disable-gpu', '--lang=en-GB'],
});
const snapshot = JSON.parse(readFileSync(`${ROOT}/public/snapshot.json`, 'utf8'));
const png = readFileSync(`${ROOT}/public/icon-192.png`);
const LINK = `l${'2'.repeat(15)}.${'cd'.repeat(32)}.${'R'.repeat(22)}`;
const TOKEN = `s${'1'.repeat(15)}.${'ab'.repeat(32)}.${'Q'.repeat(22)}`;

const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const JOINED = ago(24 * 20);
const tables = structuredClone(snapshot.tables);
tables.Users = [
  { id: 'u1', rev: 1, name: 'Ann Berg' },
  { id: 'u2', rev: 1, name: 'Bob' },
  { id: 'u3', rev: 1, name: 'Cem' },
];
tables.Places.push(
  { id: 'pho-bar', rev: 2, name: 'Pho Bar', lat: 48.2, lng: 16.37, country: 'at', cuisines: ['vietnamese'], createdAt: ago(24 * 10), createdBy: 'u1' },
  { id: 'tasca', rev: 3, name: 'Tasca', lat: 48.21, lng: 16.36, country: 'at', cuisines: ['portuguese'], createdAt: ago(5), createdBy: 'u3' },
);
tables.Recipes = [
  { id: 'dal', rev: 4, title: { en: 'Dal', de: 'Dal' }, lang: 'en', course: 'main', servings: 2, version: 1, createdAt: ago(24 * 9), createdBy: 'u1' },
  { id: 'dal-spinach', rev: 5, title: { en: 'Dal with spinach', de: 'Dal mit Spinat' }, lang: 'en', course: 'main', servings: 2, version: 1, parentId: 'dal', createdAt: ago(3), createdBy: 'u2' },
];
tables.RecipeVersions = ['dal', 'dal-spinach'].map((id, i) => ({
  id: 'v' + i, rev: 4 + i, recipeId: id, version: 1, createdAt: ago(3), createdBy: i ? 'u2' : 'u1',
  data: { servings: 2, groups: [{ items: [{ name: { en: 'Lentils' }, amount: 200, unit: 'g' }] }], steps: [{ en: 'Cook.' }] },
}));
tables.Comments = [
  { id: 'c1', rev: 6, targetType: 'place', targetId: 'pho-bar', kind: 'comment', text: 'Great broth, ask for extra herbs', createdAt: ago(30), createdBy: 'u2' },
  { id: 'c2', rev: 7, targetType: 'recipe', targetId: 'dal', kind: 'variation', text: '', data: { recipeId: 'dal-spinach', version: 1 }, createdAt: ago(3), createdBy: 'u2' },
];
tables.Ratings = [{ id: 'r1', rev: 8, targetType: 'place', targetId: 'pho-bar', userId: 'u3', overall: 4, createdAt: ago(2), createdBy: 'u3' }];
tables.Menus = [{ id: 'm1', rev: 9, placeId: 'tasca', method: 'photo', currency: 'EUR', createdAt: ago(1), createdBy: 'u3' }];
// what Ann has not seen: the variation, the rating, the menu and Cem's restaurant (the comment is older)
const SEEN = ago(24);

const state = {
  me: { id: 'u1', rev: 5, email: 'ann@x.com', name: 'Ann Berg', role: 'member', status: 'active', lang: 'en', avatarPhotoId: '', notify: { personal: 'hourly', news: 'daily', seenAt: SEEN } },
  calls: [],
  failSeen: false,
};
const ok = (data) => ({ ok: true, v: 1, data });
const fail = (code) => ({ ok: false, v: 1, error: { code, message: code } });

function api(action, args, token) {
  state.calls.push({ action, args, token: !!token });
  switch (action) {
    case 'sync': {
      const base = { rev: 20, epoch: 'e1', reset: true, tables };
      return ok(token ? { ...base, me: state.me } : base);
    }
    case 'auth.verifyLink':
      return args.token === LINK ? ok({ token: TOKEN, me: state.me }) : fail('link_invalid');
    case 'notify.seen':
      if (state.failSeen) return null; // network error
      if (args.at > state.me.notify.seenAt) state.me = { ...state.me, notify: { ...state.me.notify, seenAt: args.at } };
      return ok({ notify: state.me.notify });
    case 'notify.settings':
      state.me = { ...state.me, notify: { ...state.me.notify, ...args } };
      return ok({ notify: state.me.notify });
    case 'profile.update':
      state.me = { ...state.me, ...args };
      return ok({ me: state.me });
    default:
      return ok({});
  }
}

const logs = [];
async function newPage(viewport, context = browser) {
  const page = await context.newPage();
  await page.evaluateOnNewDocument(() => { localStorage.setItem('moleats.privacyNotice', '1'); localStorage.setItem('moleats.tour', 'declined'); });
  await page.setViewport(viewport);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('https://script.google.com/')) {
      const body = JSON.parse(req.postData() || '{}');
      const res = api(body.action, body.args || {}, body.token);
      if (!res) return req.abort('internetdisconnected');
      return req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
    }
    if (url.startsWith('https://tile.openstreetmap.org/') || url.startsWith('https://lh3.googleusercontent.com/')) return req.respond({ status: 200, contentType: 'image/png', body: png });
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
  console.log(`${cond ? 'ok' : 'FAIL'} - ${msg}`);
  if (!cond) failures++;
};
const badge = (page) => text(page, '.topbar .bell-btn .dot-count');

// ---------- 1. signed out: no bell; signed in: bell with the unread count
const phone = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.list .card');
check(!(await phone.$('.topbar .bell-btn')), 'no bell when signed out');
await phone.goto(BASE + '#/signin/' + LINK, { waitUntil: 'networkidle2' });
await phone.waitForSelector('a.account-btn');
await phone.waitForFunction(() => document.querySelector('.topbar .bell-btn .dot-count')?.textContent === '4', { timeout: 5000 }).catch(() => {});
check((await badge(phone)) === '4', `bell shows 4 unread (${await badge(phone)})`);
check((await phone.$eval('.topbar .bell-btn', (el) => el.getAttribute('aria-label'))) === 'Notifications: 4 unread', 'the bell says how many are unread');
const fits = await phone.evaluate(() => {
  const bar = document.querySelector('.topbar').getBoundingClientRect();
  return [...document.querySelectorAll('.topbar > *')].every((el) => el.getBoundingClientRect().right <= bar.right + 0.5);
});
check(fits, 'the topbar still fits on a phone');
await phone.screenshot({ path: `${OUT}/n1-bell.png` });

// ---------- 2. the list
await phone.click('.topbar .bell-btn');
await phone.waitForSelector('.note-list');
check((await phone.evaluate(() => location.hash)) === '#/notifications', 'the bell opens #/notifications');
let lines = await texts(phone, '.note-row .note-line');
check(lines.length === 5, `five notes (${lines.length})`);
check(lines[0] === 'Cem added a menu for Tasca', `newest first (${lines[0]})`);
check(lines.includes('Cem rated Pho Bar 4 ★') && lines.includes('Bob made a variation of Dal') && lines.includes('Bob commented on Pho Bar') && lines.includes('Cem added the restaurant Tasca'), 'rating, variation, comment and restaurant lines');
check(!lines.some((l) => /Dal with spinach/.test(l) && /added the recipe/.test(l)), 'a variation of her recipe is not also news');
check((await phone.$$('.note-row.is-unread')).length === 4, 'the four new ones are marked during the visit');
check((await phone.$eval('.note-row .note-line strong', (el) => el.textContent)) === 'Cem', 'names in bold');
check((await texts(phone, '.note-row .note-text')).some((x) => x === '“Great broth, ask for extra herbs”'), 'the comment text is quoted');
await phone.waitForFunction(() => !document.querySelector('.topbar .bell-btn .dot-count'), { timeout: 3000 }).catch(() => {});
check(!(await badge(phone)), 'opening the list clears the count');
const seen = state.calls.filter((c) => c.action === 'notify.seen');
check(seen.length === 1 && seen[0].args.at === tables.Menus[0].createdAt && state.me.notify.seenAt === tables.Menus[0].createdAt, 'the server learns the newest seen time');
await phone.screenshot({ path: `${OUT}/n2-list.png` });

await phone.click('.notify-page .segmented button:nth-child(2)');
lines = await texts(phone, '.note-row .note-line');
check(lines.length === 3 && !lines.some((l) => /added/.test(l)), `"For you": comment, rating, variation (${lines.length})`);
await phone.click('.notify-page .segmented button:nth-child(3)');
lines = await texts(phone, '.note-row .note-line');
check(lines.length === 2 && lines.every((l) => /added/.test(l)), '"In the group": the restaurant and the menu');
await phone.click('.notify-page .segmented button:nth-child(1)');
const rows = await phone.$$('.note-row');
await rows[2].click(); // Bob's variation
await sleep(400);
check((await phone.evaluate(() => location.hash)) === '#/recipe/dal-spinach', 'a variation opens the new recipe');
await phone.goBack();
await phone.waitForSelector('.note-list');
check((await phone.$$('.note-row.is-unread')).length === 0, 'next visit: all read');

// ---------- 3. seen while offline: kept on the device and sent later
tables.Comments.push({ id: 'c3', rev: 21, targetType: 'place', targetId: 'pho-bar', kind: 'comment', text: 'Closed on Mondays now', createdAt: ago(0.1), createdBy: 'u3' });
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await phone.reload({ waitUntil: 'networkidle2' });
await phone.waitForFunction(() => document.querySelector('.topbar .bell-btn .dot-count')?.textContent === '1', { timeout: 5000 }).catch(() => {});
check((await badge(phone)) === '1', 'a new comment: 1 unread');
state.failSeen = true;
await phone.click('.topbar .bell-btn');
await phone.waitForSelector('.note-list');
await sleep(500);
check(!(await badge(phone)) && state.me.notify.seenAt < tables.Comments[2].createdAt, 'offline: the count clears on the device, the server has not heard yet');
state.failSeen = false;
const before = state.calls.length;
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await phone.reload({ waitUntil: 'networkidle2' });
await sleep(1200);
check(!(await badge(phone)), 'after a reload the count stays cleared');
check(state.calls.slice(before).some((c) => c.action === 'notify.seen') && state.me.notify.seenAt === tables.Comments[2].createdAt, 'and the seen time is sent once the connection is back');

// ---------- 4. email settings in the profile
await phone.goto(BASE + '#/me', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.notify-settings select');
const selects = await phone.$$('.notify-settings select');
check((await selects[0].evaluate((el) => el.value)) === 'hourly' && (await selects[1].evaluate((el) => el.value)) === 'daily', 'current settings shown');
await selects[1].select('weekly');
await sleep(500);
check(state.calls.some((c) => c.action === 'notify.settings' && c.args.news === 'weekly' && !('personal' in c.args)), 'changing one sends only that');
check((await text(phone, '.notice-toast')) === 'Saved.', 'saved notice');
await phone.$eval('.notify-settings', (el) => el.scrollIntoView());
await phone.screenshot({ path: `${OUT}/n3-settings.png` });

// ---------- 5. members get a tour step for the bell
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await phone.click('.topbar .more-btn');
await phone.waitForSelector('dialog[open] .more-links');
await phone.$$eval('dialog[open] .more-links .btn', (els) => els.find((el) => el.textContent.includes('App tour'))?.click());
await phone.waitForSelector('.tour-card');
check((await text(phone, '.tour-card .tour-count')) === '1 of 15', 'signed in: 15 steps');
for (let i = 0; i < 11; i++) {
  await phone.keyboard.press('ArrowRight');
  await sleep(350);
}
await sleep(400);
check((await text(phone, '.tour-card h2')) === 'Notifications' && !!(await phone.$('.tour-spot')), 'step 12 points at the bell');
await phone.screenshot({ path: `${OUT}/n4-tour.png` });
await phone.keyboard.press('Escape');

// ---------- 6. desktop, German
const desk = await newPage({ width: 1280, height: 860 }, await browser.createBrowserContext()); // a second device
await desk.evaluateOnNewDocument(() => localStorage.setItem('moleats.lang', 'de'));
await desk.goto(BASE + '#/notifications', { waitUntil: 'networkidle2' });
await desk.waitForSelector('.notify-page');
check(!!(await desk.$('.notify-page .btn-primary')) && (await text(desk, '.notify-page h1')) === 'Benachrichtigungen', 'signed out on this device: asks to sign in (German)');
await desk.goto(BASE + '#/signin/' + LINK, { waitUntil: 'networkidle2' });
await desk.waitForSelector('a.account-btn');
await desk.goto(BASE + '#/notifications', { waitUntil: 'networkidle2' });
await desk.waitForSelector('.note-list');
lines = await texts(desk, '.note-row .note-line');
check(lines[0] === 'Cem hat Pho Bar kommentiert' && lines.includes('Bob hat eine Variante von Dal erstellt'), `German lines (${lines[0]})`);
check((await text(desk, '.note-row .note-text')) === '„Closed on Mondays now“', 'German quotation marks');
await desk.screenshot({ path: `${OUT}/n5-desktop-de.png` });

const errors = logs.filter((l) => l.startsWith('[pageerror]') || (l.startsWith('[error]') && !/net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(l)));
check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
await browser.close();
console.log(failures ? `${failures} failed` : 'notify: all ok');
process.exit(failures ? 1 : 0);
