// Browser check of the app tour: offered once on the first visit (after the privacy note), every step on
// its page with its control highlighted, keyboard, the "More" entry; phone (English) and desktop (German).
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-tour`;
rmSync(profileDir, { recursive: true, force: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/snap/bin/chromium',
  headless: true,
  userDataDir: profileDir,
  args: ['--no-first-run', '--disable-gpu', '--lang=en-GB'],
});
const snapshot = JSON.parse(readFileSync(`${ROOT}/public/snapshot.json`, 'utf8'));
const png = readFileSync(`${ROOT}/public/icon-192.png`);
const ok = (data) => ({ ok: true, v: 1, data });

function api(action, args) {
  if (action === 'sync') return ok(args.since ? { rev: snapshot.rev || 1, epoch: 'e1', upToDate: true } : { ...snapshot, rev: snapshot.rev || 1, epoch: 'e1', reset: true });
  return ok({});
}

const logs = [];
async function newPage(viewport, setup) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  if (setup) await page.evaluateOnNewDocument(setup);
  await page.setViewport(viewport);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    const json = (body) => req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
    if (url.startsWith('https://script.google.com/')) {
      const body = JSON.parse(req.postData() || '{}');
      return json(api(body.action, body.args || {}));
    }
    if (/^https:\/\/(en|de)\.wikipedia\.org\//.test(url)) return json({ batchcomplete: true, query: { pages: [] } });
    if (url.startsWith('https://tile.openstreetmap.org/') || url.startsWith('https://lh3.googleusercontent.com/')) return req.respond({ status: 200, contentType: 'image/png', body: png });
    return req.continue();
  });
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  return page;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page, sel) => page.$eval(sel, (el) => el.textContent.trim()).catch(() => null);
let failures = 0;
const check = (cond, msg) => {
  if (!cond) failures++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} - ${msg}`);
};
const clickText = (page, sel, t) =>
  page.$$eval(sel, (els, t) => {
    const el = els.find((e) => e.textContent.trim().startsWith(t));
    if (!el) throw new Error(`no ${t}`);
    el.click();
  }, t);
const count = (page, n, total) => page.waitForFunction((s) => document.querySelector('.tour-card .tour-count')?.textContent === s, { timeout: 5000 }, `${n} of ${total}`).catch(() => {});
const countDe = (page, n, total) => page.waitForFunction((s) => document.querySelector('.tour-card .tour-count')?.textContent === s, { timeout: 5000 }, `${n} von ${total}`).catch(() => {});

/** Walks through the tour: [title, highlighted?, hash] per step. */
async function walk(page, wait, total, shot) {
  const seen = [];
  for (let n = 1; n <= total; n++) {
    await wait(page, n, total);
    await sleep(250); // the spotlight glides to its control
    // highlighted: the spotlight sits on the control, and the card does not cover it
    const lit = await page.evaluate(() => {
      const spot = document.querySelector('.tour-spot')?.getBoundingClientRect();
      const card = document.querySelector('.tour-card').getBoundingClientRect();
      if (!spot) return false;
      const overlap = !(card.bottom <= spot.top || card.top >= spot.bottom || card.right <= spot.left || card.left >= spot.right);
      return spot.width > 12 && spot.height > 12 && !overlap;
    });
    seen.push([await text(page, '.tour-card h2'), lit, await page.evaluate(() => location.hash)]);
    if (n === 4) await page.screenshot({ path: `${OUT}/${shot}.png` });
    if (n < total) await page.click('.tour-card .btn-primary');
  }
  return seen;
}

// 1. phone, first visit: privacy note first, then the offer
const phone = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.goto(BASE + '#/', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.privacy-banner');
check(!(await phone.$('.tour-offer')), 'no tour offer while the privacy note shows');
await phone.click('.privacy-banner .btn');
await phone.waitForSelector('.tour-offer', { timeout: 4000 }).catch(() => {});
check((await text(phone, '.tour-offer p')) === 'New here? A short tour shows what MolEats can do.', 'tour offered after the privacy note');
await phone.screenshot({ path: `${OUT}/t0-offer.png` });
await clickText(phone, '.tour-offer .btn', 'Show me');
await phone.waitForSelector('.tour-card');
check((await text(phone, '.tour-card h2')) === 'Welcome to MolEats' && !!(await phone.$('.tour-card.is-centered')), 'the tour starts with a welcome in the middle');
check(await phone.waitForFunction(() => document.activeElement?.classList.contains('tour-card'), { timeout: 2000 }).then(() => true, () => false), 'the card has the focus');
await phone.screenshot({ path: `${OUT}/t1-welcome.png` });

const TITLES = ['Welcome to MolEats', 'The map', 'Search', 'Filters', 'Restaurant pages', 'Add a restaurant', 'Recipes', 'What can I cook?', 'Week plan', 'Shopping list', 'Grocery prices', 'Sign in to join in', 'More', 'That’s it'];
const steps = await walk(phone, count, 14, 't2-filters');
check(steps.map((s) => s[0]).join('|') === TITLES.join('|'), `every step in order (${steps.map((s) => s[0]).join(' | ')})`);
const unlit = steps.filter((s, i) => i > 0 && i < 13 && !s[1]).map((s) => s[0]);
check(unlit.length === 0, `each step highlights its control on a phone (${unlit.join(', ') || 'all'})`);
check(steps[7][2] === '#/recipes/cook' && steps[10][2] === '#/recipes/prices', 'steps open their pages');
const card = await phone.$eval('.tour-card', (el) => { const r = el.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; });
check(card[0] >= 12 && card[1] <= 378 && card[2] >= 0 && card[3] <= 844, `card on screen with a margin (${card.map(Math.round).join(',')})`);

await clickText(phone, '.tour-card .btn', 'Done');
await sleep(200);
check(!(await phone.$('.tour')) && (await phone.evaluate(() => location.hash)) === '#/', 'done: back where the tour started');
await phone.reload({ waitUntil: 'networkidle2' });
await sleep(500);
check(!(await phone.$('.tour-offer')), 'offered only once');

// 2. again from "More"; keys
await phone.click('.topbar .more-btn');
await phone.waitForSelector('dialog[open] .more-links');
await clickText(phone, 'dialog[open] .more-links .btn', 'App tour');
await count(phone, 1, 14);
await phone.keyboard.press('ArrowRight');
await count(phone, 2, 14);
check((await text(phone, '.tour-card h2')) === 'The map', 'arrow key: next step');
await phone.keyboard.press('ArrowLeft');
await count(phone, 1, 14);
check((await text(phone, '.tour-card h2')) === 'Welcome to MolEats', 'arrow key: back');
await phone.keyboard.press('Escape');
await sleep(150);
check(!(await phone.$('.tour')), 'Escape ends the tour');
await phone.evaluate(() => (location.hash = '#/list'));
await phone.click('.topbar .more-btn');
await phone.waitForSelector('dialog[open] .more-links');
await clickText(phone, 'dialog[open] .more-links .btn', 'App tour');
await count(phone, 1, 14);
await clickText(phone, '.tour-card .link-btn', 'End tour');
await sleep(150);
check(!(await phone.$('.tour')) && (await phone.evaluate(() => location.hash)) === '#/list', 'ending early goes back to the page it started on');

// 3. desktop, German
const desk = await newPage({ width: 1280, height: 860 }, () => {
  localStorage.setItem('moleats.lang', 'de');
  localStorage.setItem('moleats.privacyNotice', '1');
});
await desk.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await desk.waitForSelector('.tour-offer', { timeout: 4000 }).catch(() => {});
check((await text(desk, '.tour-offer p')) === 'Neu hier? Eine kurze Tour zeigt, was MolEats kann.', 'German offer');
await clickText(desk, '.tour-offer .btn', 'Zeig mal');
const deSteps = await walk(desk, countDe, 14, 't3-desktop-de');
check(deSteps[0][0] === 'Willkommen bei MolEats' && deSteps[11][0] === 'Anmelden zum Mitmachen', 'German steps');
const deUnlit = deSteps.filter((s, i) => i > 0 && i < 13 && !s[1]).map((s) => s[0]);
check(deUnlit.length === 0, `each step highlights its control on a desktop (${deUnlit.join(', ') || 'all'})`);
await clickText(desk, '.tour-card .btn', 'Fertig');
await sleep(150);
check((await desk.evaluate(() => location.hash)) === '#/list' && (await desk.evaluate(() => localStorage.getItem('moleats.tour'))) === 'taken', 'desktop: back to the list, remembered');

// 4. a shared link to a page: no offer there
const linked = await newPage({ width: 390, height: 844, isMobile: true, hasTouch: true }, () => localStorage.setItem('moleats.privacyNotice', '1'));
await linked.goto(BASE + '#/place/thai-isaan-kitchen', { waitUntil: 'networkidle2' });
await sleep(500);
check(!(await linked.$('.tour-offer')), 'no offer on a shared link to a restaurant');

const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
const errors = logs.filter((l) => l.startsWith('[pageerror]') || l.startsWith('[error]'));
check(errors.length === 0, `no errors${errors.length ? `: ${errors.join(' / ')}` : ''}`);
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
await browser.close();
process.exit(failures ? 1 : 0);
