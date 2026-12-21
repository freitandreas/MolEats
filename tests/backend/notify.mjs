// Notification centre: "seen up to" and email settings in the private Users.notify column, and the
// hourly email job (personal news hourly or daily, group news daily or weekly, quota reserve).
import { createGas, assert } from './gas-mock.mjs';

const g = createGas();
const { tabs, props, mails, stats, post, run } = g;
run('ensureAdminUser_(); importSeedPlaces_();');
const call = (action, args = {}, token) => post({ action, args, token });
const cid = () => crypto.randomUUID().replace(/-/g, '');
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
/** Rows written in the same millisecond would tie; the rules compare times strictly. */
const tick = () => { const t = Date.now() + 2; while (Date.now() < t); };
const me = (token) => call('sync', { since: 0 }, token).data.me;
const admin = session('admin@example.com');
const ann = member('ann@example.com', 'Ann');
const bob = member('bob@example.com', 'Bob');
const cem = member('cem@example.com', 'Cem');
call('profile.update', { lang: 'de' }, cem);
const ids = { ann: me(ann).id, bob: me(bob).id, cem: me(cem).id };
/** Emails sent by one job run, by recipient. */
function runJob(hour, weekday) {
  const before = mails.length;
  const n = run(`notifyRun_(new Date(), ${hour}, ${weekday})`);
  const out = {};
  for (const m of mails.slice(before)) out[m.to.split('@')[0]] = m;
  assert(Object.keys(out).length === n, `the job counts its emails (${n})`);
  return out;
}

// ---------- settings and "seen up to"
let n = me(ann).notify;
assert(n && n.personal === 'hourly' && n.news === 'daily' && /^\d{4}-.*Z$/.test(n.seenAt), 'defaults: personal hourly, news daily, seen since joining');
assert(!JSON.stringify(call('sync', { since: 0 }, bob).data.tables.Users).includes('seenAt'), 'the setting is private (not in the public data)');
assert(call('notify.seen', { at: new Date().toISOString() }).error.code === 'unauthorized', 'seen needs a session');
assert(call('notify.seen', { at: 'yesterday' }, ann).error.code === 'invalid_input', 'seen needs an ISO time');
assert(call('notify.seen', {}, ann).error.code === 'invalid_input', 'seen needs a time');
assert(call('notify.settings', { personal: 'always' }, ann).error.code === 'invalid_input', 'unknown personal setting refused');
assert(call('notify.settings', { news: 'hourly' }, ann).error.code === 'invalid_input', 'unknown news setting refused');
assert(call('notify.settings', {}, ann).error.code === 'invalid_input', 'nothing to change refused');
const future = new Date(Date.now() + 86400e3).toISOString();
let r = call('notify.seen', { at: future }, ann);
assert(r.ok && r.data.notify.seenAt <= new Date().toISOString(), 'seen never moves past now');
const seen1 = r.data.notify.seenAt;
r = call('notify.seen', { at: '2020-01-01T00:00:00.000Z' }, ann);
assert(r.data.notify.seenAt === seen1, 'seen never moves back');
assert(me(ann).notify.seenAt === seen1, 'every device of the member gets it with the sync');

// ---------- the first run starts the clock: no burst of old news
assert(run('notifyRun_(new Date(), 10, 3)') === 0 && props.get('NOTIFY_SINCE'), 'the first run only remembers when emails started');
tick();

// ---------- activity
const place = call('place.create', { clientId: cid(), lang: 'en', place: { name: 'Pho Bar', lat: 48.2, lng: 16.37, cuisines: ['vietnamese'] } }, ann).data.id;
tick();
call('comment.create', { targetType: 'place', targetId: place, text: '<b>Great</b> broth', clientId: cid() }, bob);
tick();
call('rating.set', { targetType: 'place', targetId: place, overall: 4, clientId: cid() }, cem);
tick();
const recipeArgs = (title) => ({
  lang: 'en',
  recipe: { title: { en: title }, course: 'main' },
  data: { servings: 2, groups: [{ items: [{ name: { en: 'Lentils' }, amount: 200, unit: 'g' }] }], steps: [{ en: 'Cook.' }] },
});
const dal = call('recipe.create', { clientId: cid(), ...recipeArgs('Dal') }, ann).data.id;
tick();
call('recipe.create', { clientId: cid(), ...recipeArgs('Dal with spinach'), variation: { parentId: dal, parentVersion: 1 } }, bob);
tick();
call('place.create', { clientId: cid(), lang: 'de', place: { name: 'Tasca', lat: 48.21, lng: 16.36 } }, cem);
tick();

// ---------- hourly: only personal news
let sent = runJob(10, 3);
assert(Object.keys(sent).join() === 'ann', 'outside the digest hour only Ann gets an email (news on her contributions)');
let m = sent.ann;
assert(m.subject === 'MolEats: 3 updates', 'subject counts the updates');
assert(/Bob commented on Pho Bar: “<b>Great<\/b> broth”/.test(m.body) && /Cem rated Pho Bar 4 ★/.test(m.body), 'comment and rating lines');
assert(/Bob made a variation of Dal: Dal with spinach/.test(m.body), 'variation line names the new recipe');
assert(!/New in the group|Tasca/i.test(m.body), 'group news wait for the daily email');
assert(m.htmlBody.includes('&lt;b&gt;Great&lt;/b&gt;') && !m.htmlBody.includes('<b>Great'), 'comment text is escaped in the HTML');
assert(/#\/notifications/.test(m.body) && /#\/me/.test(m.body), 'links to the notification centre and the settings');
assert(Object.keys(runJob(11, 3)).length === 0, 'nothing is mailed twice');

// ---------- daily digest at 18:00: group news for everyone, in their language
sent = runJob(18, 3);
assert(Object.keys(sent).sort().join() === 'admin,ann,bob,cem', 'at 18:00 everyone gets the group news');
assert(/New in the group/i.test(sent.ann.body) && /Cem added the restaurant Tasca/.test(sent.ann.body), 'Ann: the new restaurant');
assert(!/On your contributions/i.test(sent.ann.body) && !/Dal with spinach/.test(sent.ann.body), 'Ann: personal news are not repeated; the variation is not news for her');
assert(/Ann added the restaurant Pho Bar/.test(sent.bob.body) && /Ann added the recipe Dal/.test(sent.bob.body) && !/Bob added/.test(sent.bob.body), 'Bob: other people’s additions only');
assert(sent.cem.subject === 'MolEats: 3 Neuigkeiten' && /Neu in der Gruppe/i.test(sent.cem.body) && /Bob hat das Rezept Dal with spinach hinzugefügt/.test(sent.cem.body), 'Cem gets it in German');
assert(Object.keys(runJob(18, 3)).length === 0, 'a second run in the same hour sends nothing');

// ---------- settings change what is sent
assert(call('notify.settings', { personal: 'off', news: 'weekly' }, bob).data.notify.news === 'weekly', 'Bob: weekly news, no personal emails');
call('notify.settings', { news: 'off' }, cem);
call('notify.settings', { personal: 'daily' }, ann);
assert(me(bob).notify.personal === 'off', 'settings are saved');
tick();
call('rating.set', { targetType: 'recipe', targetId: call('sync', { since: 0 }).data.tables.Recipes.find((x) => x.parentId === dal).id, overall: 5, clientId: cid() }, ann);
call('comment.create', { targetType: 'recipe', targetId: dal, text: 'Made it twice', clientId: cid() }, cem);
call('place.create', { clientId: cid(), lang: 'en', place: { name: 'Night Owl', lat: 48.22, lng: 16.35 } }, ann);
tick();
assert(Object.keys(runJob(12, 3)).length === 0, 'daily personal news wait for 18:00; Bob turned personal emails off');
sent = runJob(18, 3);
assert(Object.keys(sent).sort().join() === 'admin,ann', 'at 18:00: Ann (daily) and the admin; Bob waits for Sunday, Cem turned news off');
assert(/On your contributions/i.test(sent.ann.body) && /Cem commented on Dal: “Made it twice”/.test(sent.ann.body), 'Ann’s daily personal email');
sent = runJob(18, 7);
assert(Object.keys(sent).join() === 'bob' && /Ann added the restaurant Night Owl/.test(sent.bob.body) && !/rated/.test(sent.bob.body), 'Sunday: Bob’s weekly news, without personal news');

// ---------- what the member has seen in the app is not mailed
call('notify.settings', { personal: 'hourly' }, ann);
tick();
call('comment.create', { targetType: 'place', targetId: place, text: 'Seen already', clientId: cid() }, bob);
tick();
call('notify.seen', { at: new Date().toISOString() }, ann);
assert(Object.keys(runJob(13, 3)).length === 0, 'seen in the app: no email');

// ---------- the quota reserve and inactive members
tick();
call('comment.create', { targetType: 'place', targetId: place, text: 'Hello again', clientId: cid() }, bob);
tick();
stats.quota = 30;
assert(Object.keys(runJob(14, 3)).length === 0, 'the last 30 emails of the day are kept for sign-ins');
stats.quota = 100;
call('admin.setStatus', { userId: ids.ann, status: 'blocked' }, admin);
assert(Object.keys(runJob(14, 3)).length === 0, 'a blocked member gets no emails');
call('admin.setStatus', { userId: ids.ann, status: 'active' }, admin);
assert(/Hello again/.test(runJob(15, 3).ann?.body || ''), 'later, once there is room again');
const stored = JSON.parse(tabs.Users.find((row) => row[0] === ids.ann)[tabs.Users[0].indexOf('notify')]);
assert(stored.personal === 'hourly' && stored.mailed.personal && stored.seenAt && !stored.news, 'stored: only what was chosen or happened');

// ---------- rows without an author (the starting list from setup) are not news
const all = JSON.parse(run(`JSON.stringify(notesFor_('${ids.bob}', notifyData_(snapshotNow_()), ''))`));
assert(all.filter((x) => x.kind === 'place').map((x) => x.actorId).every(Boolean) && all.some((x) => x.kind === 'place'), 'seeded restaurants are left out');

// ---------- the trigger itself
run('mailNotifications()');
assert(props.get('RUN_mailNotifications'), 'the hourly run is recorded for the status page');
console.log('notify: all ok');
