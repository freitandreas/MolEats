// Browser check of the Phase 2 account UI against a mocked Apps Script API (request interception).
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:4173/MolEats/';
const OUT = process.argv[3] || fileURLToPath(new URL('.screenshots', import.meta.url));
mkdirSync(OUT, { recursive: true });
const ROOT = fileURLToPath(new URL('../../frontend', import.meta.url));
const profileDir = `${process.env.HOME}/snap/chromium/common/pptr-account`;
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
const LINK = `l${'2'.repeat(15)}.${'cd'.repeat(32)}.${'R'.repeat(22)}`;
const REVIEW = `r${'3'.repeat(15)}.${'ef'.repeat(32)}.${'S'.repeat(22)}`;

const state = { me: null, invalidate: false, calls: [], avatarB64: '' };
const meAnn = () => ({ id: 'u1', rev: 5, email: 'ann@x.com', name: 'Ann Berg', role: 'admin', status: 'active', lang: 'en', avatarPhotoId: '' });
const ok = (data) => ({ ok: true, v: 1, data });
const fail = (code, data) => ({ ok: false, v: 1, error: { code, message: code, data } });

function api(action, args, token) {
  state.calls.push({ action, args: action === 'profile.avatar' ? { image: (args.image || '').slice(0, 8) } : args, token: token ? token.slice(0, 6) : '' });
  switch (action) {
    case 'sync': {
      const base = args.since ? { rev: snapshot.rev || 1, epoch: 'e1', upToDate: true } : { ...snapshot, rev: snapshot.rev || 1, epoch: 'e1', reset: true };
      if (token && state.invalidate) return ok({ ...base, session: 'invalid' });
      if (token && state.me) return ok({ ...base, me: state.me });
      return ok(base);
    }
    case 'auth.request':
      if (args.email === 'new@x.com') return ok({ status: 'unknown' });
      return ok({ status: 'sent' });
    case 'auth.join':
      return args.name.length < 2 ? fail('invalid_input') : ok({ status: 'requested' });
    case 'auth.verifyCode':
      if (String(args.code).replace(/\D/g, '') !== '123456') return fail('code_wrong', { attemptsLeft: 4 });
      state.me = meAnn();
      return ok({ token: TOKEN, me: state.me });
    case 'auth.verifyLink':
      if (args.token !== LINK) return fail('link_invalid');
      state.me = meAnn();
      return ok({ token: TOKEN, me: state.me });
    case 'profile.update':
      if (args.name === 'Admin') return fail('name_taken');
      state.me = { ...state.me, ...(args.name ? { name: args.name.trim() } : {}), ...(args.lang ? { lang: args.lang } : {}) };
      return ok({ me: state.me });
    case 'profile.avatar':
      state.avatarB64 = args.image || '';
      state.me = { ...state.me, avatarPhotoId: args.remove ? '' : 'p1' };
      return ok({ me: state.me, photos: args.remove ? [{ id: 'p1', deleted: true }] : [{ id: 'p1', rev: 6, targetType: 'user', targetId: 'u1', driveFileId: '1AbCdEfGhIjKlMnOp', width: 512, height: 512 }] });
    case 'admin.users':
      return ok({
        users: [
          { id: 'u9', name: 'Neu Ling', email: 'new@x.com', role: 'member', status: 'pending', requestNote: 'Friend of Ann\nfrom the climbing group', avatarPhotoId: '', createdAt: '2026-12-18T10:00:00Z', approvedAt: '', lastSeenAt: '' },
          { id: 'u1', name: 'Ann Berg', email: 'ann@x.com', role: 'admin', status: 'active', requestNote: '', avatarPhotoId: 'p1', createdAt: '2026-01-01T00:00:00Z', approvedAt: '2026-01-01T00:00:00Z', lastSeenAt: '2026-12-19T09:00:00Z' },
          { id: 'u2', name: 'Bob', email: 'bob@x.com', role: 'member', status: 'active', requestNote: '', avatarPhotoId: '', createdAt: '2026-02-01T00:00:00Z', approvedAt: '2026-02-01T00:00:00Z', lastSeenAt: '' },
        ],
      });
    case 'admin.setStatus':
      return ok({ status: args.status, mailed: args.status === 'active' });
    case 'admin.status':
      return ok({
        version: 3,
        serverTime: new Date().toISOString(),
        revs: { main: 812, prices: 40, epoch: 'e1' },
        mailQuota: 88,
        setupNeeded: true,
        tabs: [
          { name: 'Places', rows: 210, missingCols: [] },
          { name: 'Prices', rows: 0, missing: true, missingCols: ['id', 'rev'] },
        ],
        jobs: [
          { handler: 'onSheetEdit', installed: true, type: 'ON_EDIT', lastRun: new Date(Date.now() - 3600e3).toISOString() },
          { handler: 'onSheetChange', installed: false, type: '', lastRun: '' },
          { handler: 'cleanupAuthTokens', installed: true, type: 'CLOCK', lastRun: '' },
        ],
        errors: state.errorsCleared
          ? []
          : [
              { k: 'server', a: 'prices.sync', m: 'Unable to parse range: Stores!A:Z', d: 'Db:25', n: 4, f: '2026-12-20T10:00:00Z', l: new Date(Date.now() - 600e3).toISOString() },
              { k: 'client', a: 'recipes', m: "TypeError: Cannot read properties of undefined (reading 'steps')", d: 'assets/recipe-Ab1.js:1:2345 · 2026-12-21T18:00', n: 1, f: '2026-12-21T09:00:00Z', l: '2026-12-21T09:00:00Z' },
            ],
      });
    case 'admin.clearErrors':
      state.errorsCleared = true;
      return ok({ errors: [] });
    case 'review.info':
      return args.token === REVIEW
        ? ok({ user: { name: 'Neu Ling', email: 'new@x.com', requestNote: 'Hi!', createdAt: '2026-12-18T10:00:00Z', status: 'pending' }, used: false, expired: false })
        : fail('link_invalid');
    case 'review.decide':
      return ok({ status: args.decision === 'approve' ? 'active' : 'rejected', mailed: true });
    case 'auth.signOut':
      state.me = null;
      return ok({ signedOut: true });
    default:
      return fail('unknown_action');
  }
}

const logs = [];
async function newPage(viewport) {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => { localStorage.setItem('moleats.privacyNotice', '1'); localStorage.setItem('moleats.tour', 'declined'); }); // banner: see kitchen.mjs, tour: tour.mjs
  await page.setViewport(viewport);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('https://script.google.com/')) {
      const body = JSON.parse(req.postData() || '{}');
      return req.respond({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify(api(body.action, body.args || {}, body.token)),
      });
    }
    if (url.startsWith('https://lh3.googleusercontent.com/')) return req.respond({ status: 200, contentType: 'image/png', body: png });
    if (url.startsWith('https://tile.openstreetmap.org/')) return req.respond({ status: 200, contentType: 'image/png', body: png });
    return req.continue();
  });
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  return page;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page, sel) => page.$eval(sel, (el) => el.textContent.trim()).catch(() => null);
const check = (cond, msg) => console.log(`${cond ? 'ok  ' : 'FAIL'} - ${msg}`);
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const phone = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await sleep(800);

// 1. sign-in button → email step
await phone.click('button[aria-label="Sign in"]');
await phone.waitForSelector('dialog[open] input[type=email]');
await sleep(300);
await phone.screenshot({ path: `${OUT}/a1-email.png` });
check(true, 'sign-in sheet opens (lazy chunk)');

// 2. unknown email → join
await phone.type('dialog[open] input[type=email]', 'new@x.com');
await phone.click('dialog[open] button[type=submit]');
await phone.waitForSelector('dialog[open] input[name=name]');
await phone.type('dialog[open] input[name=name]', 'Neu Ling');
await phone.type('dialog[open] textarea', 'Friend of Ann');
await phone.screenshot({ path: `${OUT}/a2-join.png` });
await phone.click('dialog[open] button[type=submit]');
await sleep(400);
check((await text(phone, 'dialog[open] h2')) === 'Request sent', 'join → "Request sent"');
await phone.screenshot({ path: `${OUT}/a3-requested.png` });
await phone.click('dialog[open] .form .btn');
await sleep(300);

// 3. known email → code, wrong then right
await phone.click('button[aria-label="Sign in"]');
await phone.waitForSelector('dialog[open] input[type=email]');
await phone.$eval('dialog[open] input[type=email]', (el) => (el.value = ''));
await phone.type('dialog[open] input[type=email]', 'ann@x.com');
await phone.click('dialog[open] button[type=submit]');
await phone.waitForSelector('dialog[open] .code-input');
await phone.type('dialog[open] .code-input', '000000');
await sleep(400);
check((await text(phone, 'dialog[open] .form-error')) === 'Wrong code – 4 attempts left.', 'wrong code shows attempts left');
await phone.screenshot({ path: `${OUT}/a4-code-wrong.png` });
await phone.$eval('dialog[open] .code-input', (el) => (el.value = ''));
await phone.type('dialog[open] .code-input', '123456'); // auto-submits at 6 digits
await sleep(600);
check(!(await phone.$('dialog[open]')), 'sheet closes after sign-in');
check((await text(phone, '.notice-toast')) === 'Signed in as Ann Berg', 'notice "Signed in as Ann Berg"');
check(!!(await phone.$('a.account-btn .avatar-initials')), 'header shows initials avatar');
await phone.screenshot({ path: `${OUT}/a5-signed-in.png` });

// 4. profile: name, avatar
await phone.click('a.account-btn');
await phone.waitForSelector('.profile-head');
await sleep(300);
await phone.screenshot({ path: `${OUT}/a6-profile.png` });
check((await overflowX(phone)) <= 0, 'profile page has no horizontal overflow');
await phone.$eval('input[name=name]', (el) => (el.value = ''));
await phone.type('input[name=name]', 'Admin');
await phone.click('.form button[type=submit]');
await sleep(400);
check((await text(phone, '.form-error')) === 'This name is already taken. Please choose another one.', 'name_taken is shown');
await phone.$eval('input[name=name]', (el) => (el.value = ''));
await phone.type('input[name=name]', 'Ann B.');
await phone.click('.form button[type=submit]');
await sleep(400);
check(state.me.name === 'Ann B.' && (await text(phone, '.notice-toast')) === 'Saved', 'name saved');
const file = await phone.$('input[type=file]');
await file.uploadFile(`${ROOT}/public/icon-512.png`);
await sleep(1500);
check(state.avatarB64.startsWith('/9j/'), `avatar uploaded as JPEG (${Math.round((state.avatarB64.length * 3) / 4 / 1024)} KB)`);
check(!!(await phone.$('a.account-btn img.avatar')), 'header shows the picture');
await phone.screenshot({ path: `${OUT}/a7-profile-photo.png` });

// 5. admin page
await phone.goto(BASE + '#/admin', { waitUntil: 'networkidle2' });
await phone.waitForSelector('.user-list');
await sleep(300);
await phone.screenshot({ path: `${OUT}/a8-admin.png`, fullPage: true });
check((await overflowX(phone)) <= 0, 'admin page has no horizontal overflow');
await phone.waitForSelector('.admin-status .error-entry');
const statusText = await text(phone, '.admin-status');
check(/Run setup\(\) once/.test(statusText) && /Tab Prices is missing/.test(statusText), 'status: setup and the missing tab are flagged');
check(/Rows or tabs removed in the sheet: trigger missing/.test(statusText) && /Edits in the sheet: last run 1 hour ago/.test(statusText), 'status: triggers with their last run');
check(/Emails left today: 88/.test(statusText) && /Data version 812/.test(statusText), 'status: email quota and revisions');
check((await phone.$$('.admin-status .error-entry')).length === 2 && /4×/.test(statusText) && /prices\.sync/.test(statusText), 'status: the error log with counts');
await phone.evaluate(() => document.querySelector('.admin-status').scrollIntoView());
await phone.screenshot({ path: `${OUT}/a8b-admin-status.png` });
const clearBtn = await phone.evaluateHandle(() => [...document.querySelectorAll('.admin-status .link-btn')].find((b) => b.textContent === 'Clear log'));
phone.once('dialog', (d) => void d.accept());
await clearBtn.click();
await sleep(400);
check(state.errorsCleared && (await text(phone, '.admin-status')).includes('No errors logged.'), 'clearing the log');
await phone.click('.user-actions .btn-primary');
await sleep(500);
check((await text(phone, '.notice-toast')) === 'Approved – welcome email sent to new@x.com.', 'approve → welcome notice');

// 6. language follows to the profile
await phone.click('button[aria-label="Settings and info"]');
await sleep(300);
const [deBtn] = await phone.$$('dialog[open] .segmented button');
await deBtn.click();
await sleep(500);
check(state.me.lang === 'de', 'language change saved to profile');
await phone.keyboard.press('Escape');

// 7. server ends the session
state.invalidate = true;
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await phone.reload({ waitUntil: 'networkidle2' }); // a hash change alone does not sync again
await sleep(1200);
check(!!(await phone.$('button[aria-label="Anmelden"]')), 'invalid session → signed out (sign-in button back)');
check((await text(phone, '.notice-toast'))?.startsWith('Du wurdest abgemeldet'), 'user told about it (German)');
await phone.screenshot({ path: `${OUT}/a9-ended.png` });
state.invalidate = false;

// 8. sign-in link: token leaves the address bar at once
const linkPage = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await linkPage.goto(BASE + '#/signin/' + LINK, { waitUntil: 'domcontentloaded' });
const hashAtStart = await linkPage.evaluate(() => location.hash);
check(!hashAtStart.includes(LINK.slice(0, 10)), `token removed from URL immediately (hash now "${hashAtStart}")`);
await sleep(1500);
check(!!(await linkPage.$('a.account-btn')) && (await linkPage.evaluate(() => location.hash)) === '#/', 'link signs in and returns to the map');
const histLen = await linkPage.evaluate(() => history.length);
check(histLen <= 2, `history has no entry with the token (${histLen} entries)`);

// 9. bad link
await linkPage.goto(BASE + '#/signin/garbage', { waitUntil: 'networkidle2' });
await sleep(600);
await linkPage.screenshot({ path: `${OUT}/a10-badlink.png` });

// 10. review link (no sign-in needed)
const rev = await newPage({ width: 1280, height: 800 });
await rev.goto(BASE + '#/review/' + REVIEW, { waitUntil: 'networkidle2' });
await rev.waitForSelector('.review-facts');
await rev.screenshot({ path: `${OUT}/a11-review-desktop.png` });
await rev.click('.actions .btn-primary');
await sleep(500);
const approved = await text(rev, '.detail .notice');
check(approved === 'Approved – welcome email sent to new@x.com.' || approved === 'Angenommen – Willkommens-E-Mail an new@x.com gesendet.', `review approve works (${approved})`);

// 11. sign out
await phone.goto(BASE + '#/list', { waitUntil: 'networkidle2' });
await sleep(500);
console.log('\nAPI calls:', state.calls.map((c) => `${c.action}${c.token ? '*' : ''}`).join(' '));
const leaked = state.calls.filter((c) => c.action === 'sync' && c.token && state.calls.indexOf(c) < state.calls.findIndex((x) => x.action === 'auth.verifyCode' && x.args.code === '123456'));
check(leaked.length === 0, 'no token sent before signing in');

const policy = logs.filter((l) => /Content Security Policy|Trusted ?(Type|HTML|Script)/i.test(l));
check(policy.length === 0, `no CSP or Trusted Types violations${policy.length ? `: ${policy.join(' / ')}` : ''}`);
console.log('--- console');
console.log(logs.filter((l) => !l.includes('[vite-plugin-pwa]')).join('\n') || '(none)');
await browser.close();
