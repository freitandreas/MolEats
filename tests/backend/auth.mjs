// Phase 2 checks: join → review → welcome → code/link → session → profile/avatar → admin → sign-out → cleanup.
import { createGas, assert } from './gas-mock.mjs';

const g = createGas();
const { tabs, props, cache, mails, drive, stats, post, run } = g;
run('ensureAdminUser_(); importSeedPlaces_();');

const call = (action, args = {}, token) => post({ action, args, token });
const lastMail = () => mails[mails.length - 1];
const linkIn = (mail, kind) => new RegExp(`#/${kind}/([A-Za-z0-9._-]+)`).exec(mail.body)?.[1];
const codeIn = (mail) => /\n(\d{3}) (\d{3})\n/.exec(mail.body)?.slice(1).join('');
const col = (t, name) => tabs[t][0].indexOf(name);
const userRow = (email) => tabs.Users.find((r) => r[col('Users', 'email')] === email);
const rev = () => Number(props.get('REV'));
const syncAll = (token) => call('sync', { since: 0 }, token).data;

function jpeg(w, h, pad = 120) {
  const b = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  b.push(0xff, 0xfe, (pad + 2) >> 8, (pad + 2) & 0xff, ...new Array(pad).fill(0x20));
  b.push(0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01);
  b.push(0xff, 0xd9);
  return Buffer.from(b).toString('base64');
}

// --- validation and unknown users
assert(call('auth.request', { email: 'not-an-email' }).error.code === 'invalid_email', 'invalid email rejected');
assert(call('auth.request', { email: 'Ann@Example.com' }).data.status === 'unknown', 'unknown email → unknown');
assert(call('auth.join', { email: 'ann@example.com', name: 'A' }).error.code === 'invalid_input', 'name too short rejected');
assert(call('auth.join', { email: 'ann@example.com', name: 'admin' }).error.code === 'name_taken', 'name uniqueness is case-insensitive');

// --- join request
const revBeforeJoin = rev();
let r = call('auth.join', { email: 'Ann@Example.com', name: 'Ann <b>', note: 'Hi from\nthe group', lang: 'de' });
assert(r.ok && r.data.status === 'requested', 'join → requested');
assert(rev() === revBeforeJoin, 'join does not bump the revision');
assert(userRow('ann@example.com')[col('Users', 'status')] === 'pending', 'pending user row stored with lower-case email');
const joinMail = lastMail();
assert(joinMail.to === 'admin@example.com' && /#\/review\//.test(joinMail.body), 'admin got a review link');
assert(joinMail.htmlBody.includes('Ann &lt;b&gt;') && !joinMail.htmlBody.includes('Ann <b>'), 'user text is HTML-escaped in the email');
assert(!/[\r\n]/.test(joinMail.subject), 'subject is one line');
let s = syncAll();
assert(!s.tables.Users.some((u) => u.name?.startsWith('Ann')), 'pending user not in public sync');
assert(call('auth.join', { email: 'ann@example.com', name: 'Ann2' }).data.status === 'pending' && mails.length === 1, 'second join → pending, no new email');
assert(call('auth.request', { email: 'ann@example.com' }).data.status === 'pending', 'sign-in while pending → pending');

// --- review link
const reviewToken = linkIn(joinMail, 'review');
const tampered = reviewToken.slice(0, -2) + (reviewToken.endsWith('AA') ? 'BB' : 'AA');
let reads = stats.sheetReads;
assert(call('review.info', { token: tampered }).error.code === 'link_invalid' && stats.sheetReads === reads, 'forged review token rejected without reading the sheet');
r = call('review.info', { token: reviewToken });
assert(r.data.user.email === 'ann@example.com' && r.data.user.requestNote === 'Hi from\nthe group' && !r.data.used, 'review.info shows the request');
assert(call('review.decide', { token: reviewToken, decision: 'maybe' }).error.code === 'invalid_input', 'unknown decision rejected');
r = call('review.decide', { token: reviewToken, decision: 'approve' });
assert(r.ok && r.data.status === 'active' && r.data.mailed, 'approve → active + welcome mailed');
assert(call('review.decide', { token: reviewToken, decision: 'reject' }).error.code === 'link_used', 'review link works once');
const welcome = lastMail();
assert(welcome.to === 'ann@example.com' && welcome.subject === 'Willkommen bei MolEats', 'welcome email in the applicant’s language');
s = syncAll();
const annPublic = s.tables.Users.find((u) => u.name === 'Ann <b>');
assert(annPublic && !('email' in annPublic) && !('requestNote' in annPublic) && !('status' in annPublic), 'approved user public without private columns');

// --- code sign-in
const wcode = codeIn(welcome);
const wrong = wcode === '000000' ? '111111' : '000000';
r = call('auth.verifyCode', { email: 'ann@example.com', code: wrong });
assert(r.error.code === 'code_wrong' && r.error.data.attemptsLeft === 4, 'wrong code → 4 attempts left');
r = call('auth.verifyCode', { email: 'ANN@example.com', code: wcode.slice(0, 3) + ' ' + wcode.slice(3) });
assert(r.ok && r.data.token && r.data.me.email === 'ann@example.com' && r.data.me.role === 'member', 'code (with space) signs in');
const annTok1 = r.data.token;
assert(call('auth.verifyLink', { token: linkIn(welcome, 'signin') }).error.code === 'link_used', 'welcome link dead after its code was used');

// --- session in sync
s = call('sync', { since: rev(), epoch: 'ep1' }, annTok1).data;
assert(s.upToDate && s.me && s.me.name === 'Ann <b>', 'sync returns me with session');
reads = stats.sheetReads;
s = call('sync', { since: rev(), epoch: 'ep1' }, annTok1).data;
assert(s.me && stats.sheetReads === reads, 'cached session: sync fast path still without sheet reads');
const forged = annTok1.replace(/\.[^.]+$/, '.' + 'A'.repeat(22));
reads = stats.sheetReads;
assert(call('sync', { since: rev(), epoch: 'ep1' }, forged).data.session === 'invalid' && stats.sheetReads === reads, 'forged session → invalid, no sheet read');
assert(call('sync', { since: rev(), epoch: 'ep1' }, 'garbage').data.session === 'invalid', 'garbage token → invalid');

// --- email sign-in + rate limit
r = call('auth.request', { email: 'ann@example.com', lang: 'en' });
assert(r.data.status === 'sent' && lastMail().subject === 'Sign in to MolEats', 'active → sign-in email (UI language)');
const signinMail = lastMail();
assert(!signinMail.subject.match(/\d{6}/), 'code is not in the subject');
r = call('auth.verifyLink', { token: linkIn(signinMail, 'signin') });
assert(r.ok && r.data.token && r.data.token !== annTok1, 'sign-in link → second session');
const annTok2 = r.data.token;
assert(call('auth.verifyLink', { token: linkIn(signinMail, 'signin') }).error.code === 'link_used', 'sign-in link works once');
call('auth.request', { email: 'ann@example.com' });
call('auth.request', { email: 'ann@example.com' });
assert(call('auth.request', { email: 'ann@example.com' }).error.code === 'rate_limited', '4th sign-in email within an hour refused');

// --- code brute force
for (let i = 0; i < 5; i++) call('auth.verifyCode', { email: 'ann@example.com', code: '999999' === codeIn(lastMail()) ? '999998' : '999999' });
assert(call('auth.verifyCode', { email: 'ann@example.com', code: codeIn(lastMail()) }).error.code === 'code_expired', 'after 5 wrong guesses the right code no longer works');
assert(call('auth.verifyLink', { token: linkIn(lastMail(), 'signin') }).ok, '…but the link in that email still works');

// --- profile
assert(call('profile.update', { name: 'Ann B' }).error.code === 'unauthorized', 'profile needs a session');
assert(call('profile.update', { name: 'Admin' }, annTok1).error.code === 'name_taken', 'cannot take another user’s name');
const revBefore = rev();
r = call('profile.update', { name: '  Ann   B ', lang: 'en' }, annTok1);
assert(r.ok && r.data.me.name === 'Ann B' && r.data.me.lang === 'en' && rev() === revBefore + 1, 'profile update cleans the name and bumps the revision');
s = call('sync', { since: revBefore, epoch: 'ep1' }, annTok2).data;
assert(s.tables.Users.length === 1 && s.tables.Users[0].name === 'Ann B' && s.me.name === 'Ann B', 'other device gets the new name');

// --- avatar
assert(call('profile.avatar', { image: Buffer.from('<svg/>').toString('base64') }, annTok1).error.code === 'photo_invalid', 'non-JPEG refused');
assert(call('profile.avatar', { image: jpeg(9000, 10) }, annTok1).error.code === 'photo_invalid', 'oversized dimensions refused');
assert(drive.size === 0, 'nothing stored for refused pictures');
r = call('profile.avatar', { image: jpeg(512, 512) }, annTok1);
assert(r.ok && r.data.me.avatarPhotoId && r.data.photos[0].driveFileId === 'f1' && r.data.photos[0].width === 512, 'avatar stored with real dimensions');
assert(drive.get('f1').perms[0].type === 'anyone' && drive.get('f1').parents[0] === 'folder1', 'file in photo folder, readable by link');
const firstPhoto = r.data.me.avatarPhotoId;
r = call('profile.avatar', { image: jpeg(400, 400) }, annTok1);
assert(r.data.me.avatarPhotoId !== firstPhoto && drive.get('f1').trashed && !drive.get('f2').trashed, 'new avatar replaces and trashes the old file');
assert(r.data.photos.some((p) => p.id === firstPhoto && p.deleted), 'old photo row becomes a tombstone');
r = call('profile.avatar', { remove: true }, annTok1);
assert(r.data.me.avatarPhotoId === '' && drive.get('f2').trashed, 'avatar removed');

// --- admin
assert(call('admin.users', {}, annTok1).error.code === 'forbidden', 'members cannot list users');
call('auth.request', { email: 'admin@example.com' });
const adminTok = call('auth.verifyCode', { email: 'admin@example.com', code: codeIn(lastMail()) }).data.token;
r = call('admin.users', {}, adminTok);
assert(r.ok && r.data.users.find((u) => u.email === 'ann@example.com').status === 'active', 'admin lists users with emails');
const annId = r.data.users.find((u) => u.email === 'ann@example.com').id;
const adminId = r.data.users.find((u) => u.role === 'admin').id;
assert(call('admin.setStatus', { userId: adminId, status: 'blocked' }, adminTok).error.code === 'forbidden', 'admin cannot block itself');
assert(call('admin.setStatus', { userId: annId, status: 'deleted' }, adminTok).error.code === 'invalid_input', 'unknown status refused');

// --- reject flow
call('auth.join', { email: 'bob@example.com', name: 'Bob', lang: 'en' });
r = call('review.decide', { token: linkIn(lastMail(), 'review'), decision: 'reject' });
assert(r.data.status === 'rejected' && !r.data.mailed, 'reject → no email');
assert(call('auth.request', { email: 'bob@example.com' }).data.status === 'not_allowed', 'rejected → not_allowed');
assert(call('auth.join', { email: 'bob@example.com', name: 'Bobby' }).data.status === 'not_allowed', 'rejected cannot re-apply');
assert(!syncAll().tables.Users.some((u) => u.name === 'Bob'), 'rejected user never public');

// --- approve via admin page (review link not used)
call('auth.join', { email: 'cy@example.com', name: 'Cy' });
const cyId = call('admin.users', {}, adminTok).data.users.find((u) => u.email === 'cy@example.com').id;
r = call('admin.setStatus', { userId: cyId, status: 'active' }, adminTok);
assert(r.data.mailed && lastMail().to === 'cy@example.com', 'admin page approval sends welcome');
const cyReview = mails.filter((m) => m.to === 'admin@example.com' && m.subject.includes('Cy')).pop();
assert(call('review.decide', { token: linkIn(cyReview, 'review'), decision: 'reject' }).error.code === 'link_used', 'old review link closed after decision elsewhere');

// --- block → sessions end
r = call('admin.setStatus', { userId: annId, status: 'blocked' }, adminTok);
assert(r.ok && r.data.status === 'blocked', 'admin blocks a user');
assert(call('sync', { since: rev(), epoch: 'ep1' }, annTok1).data.session === 'invalid', 'blocked user’s session invalid');
assert(call('profile.update', { name: 'X Y' }, annTok2).error.code === 'unauthorized', 'all of the blocked user’s sessions end');
assert(syncAll().tables.Users.some((u) => u.id === annId), 'blocked user stays public (authorship)');
assert(call('auth.request', { email: 'ann@example.com' }).data.status === 'not_allowed', 'blocked → not_allowed');
r = call('admin.setStatus', { userId: annId, status: 'active' }, adminTok);
assert(r.ok && !r.data.mailed, 'unblock without a welcome email');

// --- sign out
const adminTok2 = call('auth.verifyLink', { token: linkIn(mails.filter((m) => m.to === 'admin@example.com' && /Sign in/.test(m.subject)).pop(), 'signin') });
assert(adminTok2.error?.code === 'link_used', 'admin’s used link stays used');
assert(call('auth.signOut', {}, adminTok).ok && call('admin.users', {}, adminTok).error.code === 'unauthorized', 'sign out ends this session');

// --- session extension + cleanup
call('auth.request', { email: 'cy@example.com', lang: 'en' });
const cyTok = call('auth.verifyCode', { email: 'cy@example.com', code: codeIn(lastMail()) }).data.token;
const cySid = cyTok.split('.')[0];
const expCol = col('AuthTokens', 'expiresAt');
const cyRow = tabs.AuthTokens.find((x) => x[0] === cySid);
cyRow[expCol] = new Date(Date.now() + 10 * 864e5).toISOString();
cache.delete('sess:' + cySid);
assert(call('sync', { since: rev(), epoch: 'ep1' }, cyTok).data.me, 'session still valid near expiry');
assert(Date.parse(cyRow[expCol]) > Date.now() + 89 * 864e5, 'session extended to 90 days on use');
cyRow[expCol] = new Date(Date.now() - 1000).toISOString();
cache.delete('sess:' + cySid);
assert(call('sync', { since: rev(), epoch: 'ep1' }, cyTok).data.session === 'invalid', 'expired session invalid');
call('auth.request', { email: 'admin@example.com' });
const liveTok = call('auth.verifyCode', { email: 'admin@example.com', code: codeIn(lastMail()) }).data.token;
const tokensBefore = tabs.AuthTokens.filter((x) => x[0]).length - 1;
for (const row of tabs.AuthTokens.slice(1)) if (row[col('AuthTokens', 'type')] !== 'session') row[expCol] = '2020-01-01T00:00:00.000Z';
run('cleanupAuthTokens()');
const remaining = run(`readAuthTokens_()`);
assert(remaining.length === 1 && remaining[0].id === liveTok.split('.')[0] && remaining.every((t) => t.type === 'session' && !t.usedAt && Date.parse(t.expiresAt) > Date.now()), `cleanup keeps only live sessions (${tokensBefore} → ${remaining.length})`);
cache.clear();
assert(call('admin.users', {}, liveTok).ok, 'live session still works after cleanup (cold cache)');
const cyTok2Req = call('auth.request', { email: 'cy@example.com' });
assert(cyTok2Req.data.status === 'sent', 'sign-in works after cleanup (append after rewritten rows)');
const cyTok2 = call('auth.verifyCode', { email: 'cy@example.com', code: codeIn(lastMail()) }).data.token;
assert(call('sync', { since: rev(), epoch: 'ep1' }, cyTok2).data.me.name === 'Cy', 'new session valid after cleanup');

// --- sign out everywhere
call('auth.request', { email: 'cy@example.com' });
const cyTok3 = call('auth.verifyCode', { email: 'cy@example.com', code: codeIn(lastMail()) }).data.token;
r = call('auth.signOutAll', {}, cyTok3);
assert(r.data.signedOut === 2 && call('sync', { since: rev(), epoch: 'ep1' }, cyTok2).data.session === 'invalid', 'sign out everywhere ends all sessions');

// --- quota
stats.quota = 0;
assert(call('auth.join', { email: 'dee@example.com', name: 'Dee' }).error.code === 'email_quota', 'no quota → clear error before anything is stored');
assert(!tabs.Users.some((x) => x[col('Users', 'email')] === 'dee@example.com'), 'no pending row without the admin email');

console.log(`\nAll auth checks passed. Emails sent: ${mails.length}`);
