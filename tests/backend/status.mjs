// Error log and status: server errors and app reports go into a short, masked log; the admin sees it
// with a health check (tabs, columns, triggers, quota) and gets new errors in the daily email.
import { createGas, assert } from './gas-mock.mjs';

const g = createGas();
const { tabs, props, cache, mails, post, run, triggers } = g;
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
const log = () => JSON.parse(props.get('ERRLOG') || '[]');

// ---------- server errors
run("var realList_ = actionDeviceList_; actionDeviceList_ = function () { throw new Error('Boom for ann@example.com with token ' + 'Ab1'.repeat(10)); };");
let r = call('device.list', {}, ann);
assert(!r.ok && r.error.code === 'server_error' && !/Boom/.test(JSON.stringify(r)), 'the caller gets a generic server error, not the message');
let e = log();
assert(e.length === 1 && e[0].k === 'server' && e[0].a === 'device.list' && e[0].n === 1, 'the error is logged with its action');
assert(!/ann@example\.com/.test(e[0].m) && /<email>/.test(e[0].m) && /<id>/.test(e[0].m) && !/Ab1Ab1/.test(e[0].m), 'email addresses and tokens are masked');
assert(!JSON.stringify(e).includes('Ann') && !JSON.stringify(e).includes('"u'), 'no user names or ids in the log');
call('device.list', {}, ann);
call('device.list', {}, ann);
e = log();
assert(e.length === 1 && e[0].n === 3 && e[0].l >= e[0].f, 'the same error is counted, not repeated');
run('actionDeviceList_ = realList_;');
assert(call('device.list', {}, ann).ok, 'back to normal');
assert(call('device.list', {}).error.code === 'unauthorized' && log().length === 1, 'expected API errors (unauthorized) are not logged');

// ---------- errors from the app
assert(call('log.client', {}).error.code === 'invalid_input', 'a report needs a message');
assert(call('log.client', { message: 'x'.repeat(301) }).error.code === 'invalid_input', 'message at most 300 characters');
assert(call('log.client', { message: 'x', route: 'prices/../x' }).error.code === 'invalid_input', 'route must be a route name');
assert(call('log.client', { message: 'x', build: '<b>' }).error.code === 'invalid_input', 'build must be a build id');
r = call('log.client', { message: "TypeError: Cannot read properties of undefined (reading 'x')", where: 'index-Ab12.js:1:2345', route: 'prices', build: '2026-12-21' });
assert(r.ok && r.data.logged, 'anyone can report an app error (no sign-in needed)');
e = log();
const c = e.find((x) => x.k === 'client');
assert(c && c.a === 'prices' && /Cannot read/.test(c.m) && /index-Ab12\.js/.test(c.d) && /2026-12-21/.test(c.d), 'route, message, place and build are kept');
for (let i = 0; i < 25; i++) call('log.client', { message: 'flood ' + i });
assert(log().filter((x) => /^flood/.test(x.m)).length === 19, 'all devices together get 20 reports per 10 minutes');
assert(call('log.client', { message: 'one more' }).data.logged === false, 'then reports are dropped quietly');
for (const k of [...cache.keys()].filter((k) => k.startsWith('clog:'))) cache.delete(k);
for (let i = 0; i < 20; i++) call('log.client', { message: 'long '.repeat(40) + i, where: 'w'.repeat(120) });
assert(props.get('ERRLOG').length <= 8500 && log().length <= 40, 'the log stays within one Script Property (≤ 8.5 kB, ≤ 40 entries)');
assert(log()[0].m.startsWith('long'), 'newest first');

// ---------- the status page
assert(call('admin.status', {}, ann).error.code === 'forbidden', 'status is for the admin only');
assert(call('admin.status', {}).error.code === 'unauthorized', 'status needs a session');
let s = call('admin.status', {}, admin).data;
assert(s.tabs.every((t) => !t.missing && t.missingCols.length === 0), 'all tabs and columns present');
assert(s.tabs.find((t) => t.name === 'Places').rows > 0 && s.tabs.find((t) => t.name === 'Users').rows === 2, 'row counts');
assert(s.jobs.length === 4 && s.jobs.every((j) => j.installed) && !s.setupNeeded, 'the triggers are installed');
assert(s.mailQuota > 0 && s.revs.main > 0 && s.revs.epoch === 'ep1' && s.version >= 1, 'quota, revisions and version');
assert(s.errors.length === log().length, 'the error log is included');
const t0 = s.jobs.find((j) => j.handler === 'cleanupAuthTokens');
assert(!t0.lastRun, 'no daily run yet');

// broken setup: a tab without a column, a missing tab, a missing trigger
tabs.Places[0] = tabs.Places[0].filter((x) => x !== 'hours');
delete tabs.Feedback;
triggers.splice(triggers.indexOf('onSheetChange'), 1);
s = call('admin.status', {}, admin).data;
assert(s.tabs.find((t) => t.name === 'Places').missingCols.join() === 'hours', 'a missing column is reported');
assert(s.tabs.find((t) => t.name === 'Feedback').missing, 'a missing tab is reported');
assert(s.setupNeeded && !s.jobs.find((j) => j.handler === 'onSheetChange').installed, 'a missing trigger asks for setup()');

// ---------- daily email
run("actionDeviceList_ = function () { throw new Error('Boom again'); };");
for (let i = 0; i < 3; i++) call('device.list', {}, ann);
run('actionDeviceList_ = realList_;');
const before = mails.length;
run('cleanupAuthTokens();');
const digest = mails.slice(before).find((m) => /new errors?/.test(m.subject));
assert(digest && digest.to === 'admin@example.com' && /device\.list/.test(digest.body) && /more in the app/.test(digest.body), 'the daily job emails new errors to the admin');
assert(!/ann@example\.com/.test(digest.body), 'without personal data');
assert(call('admin.status', {}, admin).data.jobs.find((j) => j.handler === 'cleanupAuthTokens').lastRun, 'the daily run is recorded');
const n = mails.length;
run('mailErrorDigest_();');
assert(mails.length === n, 'nothing new → no second email');
for (const k of [...cache.keys()].filter((k) => k.startsWith('clog:'))) cache.delete(k);
for (const t = Date.now(); Date.now() <= t + 1; ); // a later millisecond than the last error mailed
call('log.client', { message: 'after the email' });
run('mailErrorDigest_();');
assert(mails.length === n + 1 && /1 new error/.test(mails[n].subject), 'only errors since the last email');

// ---------- clearing
assert(call('admin.clearErrors', {}, ann).error.code === 'forbidden', 'only the admin clears the log');
assert(call('admin.clearErrors', {}, admin).ok && log().length === 0, 'the admin clears the log');
