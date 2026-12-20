// Phase 6 checks: a member's devices (names, keys, presence, signing out another device), the encrypted
// relay between them (memory cache, opt-in sheet inbox, cleanup) and feedback (send, limits, admin, digest).
import { createGas, assert } from './gas-mock.mjs';

const g = createGas();
const { tabs, props, cache, mails, post, run } = g;
run('ensureAdminUser_(); importSeedPlaces_();');
const call = (action, args = {}, token) => post({ action, args, token });
const codeIn = (mail) => /\n(\d{3}) (\d{3})\n/.exec(mail.body)?.slice(1).join('');
const linkIn = (mail, kind) => new RegExp(`#/${kind}/([A-Za-z0-9._-]+)`).exec(mail.body)?.[1];
const col = (t, name) => tabs[t][0].indexOf(name);
const sidOf = (token) => token.split('.')[0];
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
const phone = member('ann@example.com', 'Ann');
const laptop = session('ann@example.com');
const bob = member('bob@example.com', 'Bob');
const [P, L, B] = [phone, laptop, bob].map(sidOf);
const KEY = 'B' + 'x'.repeat(86);
const KEY2 = 'B' + 'y'.repeat(86);

// ---------- the device list
assert(call('device.list').error.code === 'unauthorized', 'device list needs a session');
let r = call('device.list', {}, phone);
let devs = r.data.devices;
assert(devs.length === 2 && devs.every((d) => [P, L].includes(d.id)), 'Ann sees her two devices (not Bob’s)');
assert(devs.find((d) => d.id === P).current && !devs.find((d) => d.id === L).current, 'this device is marked');
assert(devs.find((d) => d.id === P).online && !devs.find((d) => d.id === L).online, 'a device that made no request yet is not online');
call('sync', { since: 0 }, laptop);
assert(call('device.list', {}, phone).data.devices.find((d) => d.id === L).online, 'the laptop is online after a request');
assert(devs.every((d) => !d.key && d.name === '' && Date.parse(d.lastSeen) > 0), 'no names or keys yet');

// ---------- names and keys
assert(call('device.update', { name: 'x'.repeat(41) }, phone).error.code === 'invalid_input', 'device name at most 40 characters');
assert(call('device.update', {}, phone).error.code === 'invalid_input', 'nothing to change refused');
assert(call('device.update', { key: 'short' }, phone).error.code === 'invalid_input', 'malformed key refused');
assert(call('device.update', { key: KEY.slice(0, 86) + '=' }, phone).error.code === 'invalid_input', 'key must be base64url without padding');
r = call('device.update', { name: 'Ann’s <phone>', key: KEY }, phone);
assert(r.ok && r.data.devices.find((d) => d.id === P).name === 'Ann’s <phone>' && r.data.devices.find((d) => d.id === P).key === KEY, 'name and key of this device stored');
assert(call('device.update', { id: P, key: KEY2 }, laptop).error.code === 'forbidden', 'a device cannot set another device’s key');
assert(call('device.update', { id: P, name: 'Phone' }, laptop).data.devices.find((d) => d.id === P).name === 'Phone', 'renaming another own device works');
assert(call('device.update', { id: P, name: 'Mine now' }, bob).error.code === 'not_found', 'renaming someone else’s device → not found');
assert(call('device.update', { id: 'nope', name: 'x' }, bob).error.code === 'invalid_input', 'malformed device id refused');
call('device.update', { key: KEY2, name: 'Laptop' }, laptop);
const row = tabs.AuthTokens.find((x) => x[0] === P);
assert(row[col('AuthTokens', 'deviceName')] === 'Phone' && row[col('AuthTokens', 'deviceKey')] === KEY, 'stored on the session row');
assert(call('device.list', {}, bob).data.devices.length === 1, 'Bob sees only his own device');

// ---------- relay through the memory cache
const msg = (to, data, keep) => ({ to, data, ...(keep ? { keep: true } : {}) });
assert(call('relay.sync', { send: [msg(L, 'a<b')] }, phone).error.code === 'invalid_input', 'message data must be base64url parts');
assert(call('relay.sync', { send: [msg(L, 'a'.repeat(90001))] }, phone).error.code === 'invalid_input', 'message at most 90,000 characters');
assert(call('relay.sync', { send: new Array(11).fill(msg(L, 'abc')) }, phone).error.code === 'invalid_input', 'at most 10 messages per request');
assert(call('relay.sync', { send: 'x' }, phone).error.code === 'invalid_input', 'send must be a list');
r = call('relay.sync', { send: [msg(L, '1.z.iv1.ct1'), msg(P, '1.z.self'), msg(B, '1.z.bob')] }, phone);
assert(r.ok && r.data.sent.map((s) => s.status).join() === 'cached,unknown,unknown', 'to the laptop: cached; to itself or Bob’s device: unknown');
assert(r.data.messages.length === 0 && r.data.devices.length === 2, 'nothing for the phone yet; the device list comes along');
assert(call('relay.sync', { send: [msg(P, '1.z.frombob')] }, bob).data.sent[0].status === 'unknown', 'Bob cannot send to Ann’s phone');
r = call('relay.sync', {}, laptop);
const m1 = r.data.messages[0];
assert(r.data.messages.length === 1 && m1.from === P && m1.data === '1.z.iv1.ct1' && m1.at > 0, 'the laptop fetches the phone’s message');
assert(call('relay.sync', { since: { [P]: m1.at } }, laptop).data.messages.length === 0, 'nothing newer than `since`');
assert(call('relay.sync', {}, laptop).data.messages.length === 1, 'without `since` the message is still there (memory, ≤ 6 h)');
assert(!tabs.DeviceInbox.slice(1).some((x) => x.length), 'nothing was written to the sheet');
assert(call('relay.sync', {}, phone).data.messages.length === 0, 'the phone does not get its own message back');

// ---------- the opt-in inbox in the sheet
r = call('relay.sync', { send: [msg(L, '1.z.kept1', true)] }, phone);
assert(r.data.sent[0].status === 'kept' && props.get('inbox.' + L) === '1', 'kept: sheet row + inbox flag for the laptop');
call('relay.sync', { send: [msg(L, '1.z.kept2', true)] }, phone);
const inboxRows = () => tabs.DeviceInbox.slice(1).filter((x) => x[0]);
assert(inboxRows().length === 1 && inboxRows()[0][col('DeviceInbox', 'data')] === '1.z.kept2', 'one row per (to, from): the newest replaces the last');
assert(inboxRows()[0][col('DeviceInbox', 'userId')] && inboxRows()[0][col('DeviceInbox', 'id')] === `${L}:${P}`, 'row id is to:from');
cache.delete(`relay:${L}:${P}`); // the memory copy expired (6 h)
r = call('relay.sync', { since: { [P]: m1.at } }, laptop);
assert(r.data.messages.length === 1 && r.data.messages[0].data === '1.z.kept2', 'the laptop gets the kept message from the sheet');
assert(inboxRows().length === 0 && !props.has('inbox.' + L), 'fetched: the row is emptied and the flag removed');
assert(call('relay.sync', {}, laptop).data.messages.length === 0, 'fetched only once');
r = call('relay.sync', { send: [msg(L, '1.z.' + 'a'.repeat(46000), true)] }, phone);
assert(r.data.sent[0].status === 'too_large' && inboxRows().length === 0, 'too large for a sheet cell: memory only');
assert(call('relay.sync', {}, laptop).data.messages[0].data.length > 46000, 'the large message still arrives through memory');

// both copies: only the newest per sender
call('relay.sync', { send: [msg(P, '1.z.old', true)] }, laptop);
call('relay.sync', { send: [msg(P, '1.z.new')] }, laptop);
r = call('relay.sync', {}, phone);
assert(r.data.messages.length === 1 && r.data.messages[0].data === '1.z.new', 'memory and sheet copy → the newest one');

// ---------- signing out another device
assert(call('device.signOut', { id: 'bad' }, phone).error.code === 'invalid_input', 'malformed id refused');
assert(call('device.signOut', { id: B }, phone).error.code === 'not_found', 'cannot sign out Bob’s device');
call('relay.sync', { send: [msg(L, '1.z.forlost', true)] }, phone);
r = call('device.signOut', { id: L }, phone);
assert(r.ok && r.data.devices.length === 1 && r.data.devices[0].id === P, 'the laptop is signed out');
assert(call('device.list', {}, laptop).error.code === 'unauthorized', 'the laptop’s session no longer works');
assert(!cache.has(`relay:${L}:${P}`), 'its memory messages are gone');
assert(call('relay.sync', { send: [msg(L, '1.z.late')] }, phone).data.sent[0].status === 'unknown', 'no more messages to it');

// ---------- cleanup: messages for signed-out devices, expired ones, stale flags
const tablet = session('ann@example.com');
const T = sidOf(tablet);
call('relay.sync', { send: [msg(T, '1.z.t1', true)] }, phone);
assert(inboxRows().length === 2, 'rows for the lost laptop and the tablet');
props.set('inbox.sdeadbeefdeadbee', '1');
run('cleanupAuthTokens()');
assert(inboxRows().length === 1 && inboxRows()[0][col('DeviceInbox', 'toDevice')] === T, 'cleanup drops the signed-out device’s row and keeps the tablet’s');
assert(props.has('inbox.' + T) && !props.has('inbox.' + L) && !props.has('inbox.sdeadbeefdeadbee'), 'stale inbox flags removed');
inboxRows()[0][col('DeviceInbox', 'expiresAt')] = '2020-01-01T00:00:00.000Z';
cache.delete(`relay:${T}:${P}`);
assert(call('relay.sync', {}, tablet).data.messages.length === 0, 'an expired kept message is not delivered');
run('cleanupAuthTokens()');
assert(inboxRows().length === 0 && !props.has('inbox.' + T), 'cleanup removes expired rows');
assert(call('relay.sync', {}, tablet).ok, 'relay works after cleanup');

// ---------- feedback
const fb = (args, token = phone) => call('feedback.send', { clientId: 'f'.repeat(16), area: 'plan', kind: 'idea', text: 'Please add a print view.', ...args }, token);
assert(fb({}, '').error.code === 'unauthorized', 'feedback needs a session');
assert(fb({ area: 'weather' }).error.code === 'invalid_input', 'unknown area refused');
assert(fb({ kind: 'rant' }).error.code === 'invalid_input', 'unknown kind refused');
assert(fb({ text: 'ok' }).error.code === 'invalid_input', 'text at least 3 characters');
assert(fb({ text: 'x'.repeat(2001) }).error.code === 'invalid_input', 'text at most 2000 characters');
assert(fb({ rating: 6 }).error.code === 'invalid_input', 'rating 1–5');
assert(fb({ clientId: 'xyz' }).error.code === 'invalid_input', 'client id required');
const fbRows = () => tabs.Feedback.slice(1).filter((x) => x[0]);
assert(fb({ rating: 4, text: 'Please add\na <print> view.' }).data.sent && fbRows().length === 1, 'feedback stored');
assert(fb({ rating: 4 }).data.sent && fbRows().length === 1, 'a retried request adds no second row');
const f1 = fbRows()[0];
assert(f1[col('Feedback', 'status')] === 'new' && f1[col('Feedback', 'rating')] === 4 && f1[col('Feedback', 'text')] === 'Please add\na <print> view.', 'row: status new, rating, multi-line text');
assert(call('feedback.send', { clientId: 'b'.repeat(16), area: 'new', kind: 'bug', text: '=HYPERLINK("x")' }, bob).ok, 'Bob sends feedback (formula-like text is stored as text)');
for (let i = 0; i < 19; i++) fb({ clientId: i.toString(16).padStart(16, 'a') });
assert(fb({ clientId: 'c'.repeat(16) }).error.code === 'rate_limited', 'at most 20 per member and day');
assert(call('admin.feedback', {}, phone).error.code === 'forbidden', 'only the admin reads feedback');
r = call('admin.feedback', {}, admin);
const list = r.data.feedback;
assert(list.length === 21 && list.some((f) => f.name === 'Bob' && f.area === 'new' && f.kind === 'bug') && list.find((f) => f.id === f1[0]).name === 'Ann', 'admin sees all feedback with names');
assert(call('admin.feedbackStatus', { id: f1[0], status: 'gone' }, admin).error.code === 'invalid_input', 'unknown status refused');
assert(call('admin.feedbackStatus', { id: f1[0], status: 'done' }, phone).error.code === 'forbidden', 'members cannot change the status');
assert(call('admin.feedbackStatus', { id: f1[0], status: 'done' }, admin).data.status === 'done', 'admin marks it done');
assert(call('admin.feedback', {}, admin).data.feedback.find((f) => f.id === f1[0]).status === 'done', 'status stored');

const before = mails.length;
run('cleanupAuthTokens()');
const digest = mails[mails.length - 1];
assert(mails.length === before + 1 && digest.to === 'admin@example.com' && digest.subject === 'MolEats: 20 new feedback', `one digest email for the open feedback (${digest.subject})`);
assert(digest.htmlBody.includes('=HYPERLINK') && digest.htmlBody.includes('#/admin'), 'digest quotes the feedback and links the admin page');
assert(fbRows().filter((x) => x[col('Feedback', 'mailedAt')]).length === 20, 'mailed rows are marked');
run('cleanupAuthTokens()');
assert(mails.length === before + 1, 'no second digest for the same feedback');

console.log('\nAll device, relay and feedback checks passed.');
