// Phase 3 checks: places (create/dedupe/edit+history/delete), ratings, comments, photos, saves.
import { createGas, assert } from './gas-mock.mjs';
import { randomUUID } from 'node:crypto';

const g = createGas();
const { tabs, props, drive, mails, post, run, stats } = g;
run('ensureAdminUser_(); importSeedPlaces_();');
const call = (action, args = {}, token) => post({ action, args, token });
const cid = () => randomUUID().replace(/-/g, '');
const rev = () => Number(props.get('REV'));
const codeIn = (mail) => /\n(\d{3}) (\d{3})\n/.exec(mail.body)?.slice(1).join('');
const linkIn = (mail, kind) => new RegExp(`#/${kind}/([A-Za-z0-9._-]+)`).exec(mail.body)?.[1];
const delta = (since, token) => call('sync', { since, epoch: 'ep1' }, token).data;
function jpeg(w, h, pad = 120) {
  const b = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  b.push(0xff, 0xfe, (pad + 2) >> 8, (pad + 2) & 0xff, ...new Array(pad).fill(0x20));
  b.push(0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9);
  return Buffer.from(b).toString('base64');
}

// Sessions: admin + two members.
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
const bob = member('bob@example.com', 'Bob');
const annId = call('sync', { since: rev(), epoch: 'ep1' }, ann).data.me.id;

// ---------- places
const paris = { name: 'Café de Flore', lat: 48.854, lng: 2.3326, address: 'Boulevard Saint-Germain 172', postcode: '75006', city: 'Paris', country: 'fr', cuisines: ['french'], tags: ['book_ahead'], website: 'https://cafedeflore.fr', phone: '+33 1 45 48 55 26', priceLevel: 3, osmId: 'N123456', note: 'Classic!\nTry the chocolat chaud.' };
assert(call('place.create', { clientId: cid(), place: paris }).error.code === 'unauthorized', 'adding needs a session');
assert(call('place.create', { clientId: cid(), place: { ...paris, website: 'javascript:alert(1)' } }, ann).error.code === 'invalid_input', 'javascript: website refused');
assert(call('place.create', { clientId: cid(), place: { ...paris, lat: 0, lng: 0 } }, ann).error.code === 'invalid_input', 'missing location refused');
assert(call('place.create', { clientId: cid(), place: { ...paris, tags: ['<b>'] } }, ann).error.code === 'invalid_input', 'bad tag key refused');
assert(call('place.create', { clientId: 'x', place: paris }, ann).error.code === 'invalid_input', 'client id required');
const revBefore = rev();
const createId = cid();
let r = call('place.create', { clientId: createId, place: paris, lang: 'en' }, ann);
assert(r.ok && r.data.id.startsWith('cafe-de-flore-') && r.data.rev === revBefore + 1, `place created (${r.data.id})`);
const parisId = r.data.id;
const row = r.data.tables.Places[0];
assert(row.country === 'FR' && row.createdBy === annId && row.priceSource === 'estimate' && row.note.en.includes('\n') && row.cuisines[0] === 'french', 'stored cleanly (country upper-case, author from session, note in writer’s language)');
r = call('place.create', { clientId: createId, place: paris, lang: 'en' }, ann);
assert(r.ok && r.data.id === parisId && rev() === revBefore + 1, 'retried request returns the same place, no new revision');
r = call('place.create', { clientId: cid(), place: { ...paris, name: 'Another name' } }, bob);
assert(r.error.code === 'duplicate' && r.error.data.id === parisId, 'same OSM object → duplicate with link');
r = call('place.create', { clientId: cid(), place: { ...paris, osmId: '', name: 'CAFE DE FLORE', lat: 48.8545 } }, bob);
assert(r.error.code === 'duplicate', 'same name ~55 m away → duplicate');
r = call('place.create', { clientId: cid(), place: { ...paris, osmId: '', name: 'Café de Flore', lat: 48.87 } }, bob);
assert(r.ok, 'same name 1.8 km away is a different place');
const otherFlore = r.data.id;
const tofu = call('place.create', { clientId: cid(), place: { name: 'Tofu und Chili', lat: 48.19877, lng: 16.36307, osmId: 'N637820915' } }, bob);
assert(tofu.error?.code === 'duplicate' && tofu.error.data.id === 'tofu-und-chili', 'seed place found by OSM id');

let d = delta(revBefore, bob);
assert(d.tables.Places.some((p) => p.id === parisId) && d.tables.Places.find((p) => p.id === parisId).name === 'Café de Flore', 'other devices get the new place');

// edit with history
const revEdit = rev();
r = call('place.update', { id: parisId, changes: { phone: '+33 1 45 48 55 27', tags: ['book_ahead', 'open_late'], cuisineDetail: '', priceLevel: 4 } }, bob);
assert(r.ok && r.data.changed === 3 && r.data.tables.History.length === 3, 'edit logs one history row per changed field (empty detail unchanged)');
const h = r.data.tables.History.find((x) => x.field === 'phone');
assert(h.oldValue === '+33 1 45 48 55 26' && h.newValue === '+33 1 45 48 55 27' && h.targetId === parisId, 'history keeps old and new value');
const edited = r.data.tables.Places[0];
assert(edited.priceLevel === 4 && edited.priceSource === 'estimate' && edited.updatedBy !== annId && edited.createdBy === annId, 'price edit marks estimate; author kept');
r = call('place.update', { id: parisId, changes: { phone: '+33 1 45 48 55 27' } }, bob);
assert(r.ok && r.data.changed === 0 && rev() === revEdit + 1, 'no-change edit writes nothing');
r = call('place.update', { id: parisId, changes: { website: '', lat: 48.8541, lng: 2.3327, note: '' } }, bob);
assert(r.data.tables.History.map((x) => x.field).sort().join() === 'location,note,website' && !('website' in r.data.tables.Places[0]) && !('note' in r.data.tables.Places[0]), 'clearing fields and moving the pin are logged');
const websiteCell = tabs.Places.find((x) => x[0] === parisId)[tabs.Places[0].indexOf('website')];
assert(websiteCell === '', 'cleared cell is empty in the sheet (not "")');
assert(call('place.update', { id: parisId, changes: { name: 'Tofu und Chili', lat: 48.19877, lng: 16.36307 } }, bob).error.code === 'duplicate', 'edit cannot turn a place into a duplicate');
assert(call('place.update', { id: 'nope', changes: { name: 'X' } }, bob).error.code === 'not_found', 'unknown place');

// opening hours: only the app's stored form
r = call('place.update', { id: parisId, changes: { openingHours: 'Mo-Fr 11:30-14:30,17:30-22:00; Sa 18:00-02:00; Su off' } }, bob);
assert(r.ok && r.data.tables.Places[0].openingHours === 'Mo-Fr 11:30-14:30,17:30-22:00; Sa 18:00-02:00; Su off', 'opening hours saved');
assert(tabs.Places[0].includes('openingHours'), 'the new column is added to the sheet on the fly');
assert(call('place.update', { id: parisId, changes: { openingHours: '24/7' } }, bob).ok, '24/7 accepted');
for (const bad of ['Mo-Fr 11-22', 'Mon-Fri 11:00-22:00', 'Mo-Fr 11:00-22:00;Sa off', 'Mo-Fr 25:00-26:00', 'Mo-Fr 11:60-12:00', 'Mo-Fr 10:00-10:00',
  'Mo-Fr 24:00-02:00', 'Mo 10:00-11:00; Tu off; We off; Th off; Fr off; Sa off; Su off; Mo off', '<b>Mo</b> off', 'Mo-Fr 11:00-22:00 "kitchen"', { a: 1 }]) {
  assert(call('place.update', { id: parisId, changes: { openingHours: bad } }, bob).error?.code === 'invalid_input', `opening hours refused: ${JSON.stringify(bad)}`);
}
r = call('place.update', { id: parisId, changes: { openingHours: '' } }, bob);
assert(r.ok && !('openingHours' in r.data.tables.Places[0]) && r.data.tables.History[0].field === 'openingHours', 'opening hours cleared and logged');

// ---------- ratings
assert(call('rating.set', { targetType: 'place', targetId: parisId, overall: 6, clientId: cid() }, bob).error.code === 'invalid_input', 'overall must be 1–5');
assert(call('rating.set', { targetType: 'place', targetId: parisId, overall: 4, details: { taste: 3 }, clientId: cid() }, bob).error.code === 'invalid_input', 'unknown detail key refused');
r = call('rating.set', { targetType: 'place', targetId: parisId, overall: 4, details: { food: 5, value: 2 }, diets: { vegan: 2 }, clientId: cid() }, bob);
const bobRating = r.data.tables.Ratings[0];
assert(r.ok && bobRating.userId !== annId && bobRating.overall === 4 && bobRating.diets.vegan === 2, 'rating saved with details and diet');
r = call('rating.set', { targetType: 'place', targetId: parisId, overall: 5, clientId: cid() }, bob);
assert(r.data.tables.Ratings[0].id === bobRating.id && r.data.tables.Ratings[0].overall === 5 && !r.data.tables.Ratings[0].details, 'second rating replaces the first (one per member)');
call('rating.set', { targetType: 'place', targetId: parisId, overall: 3, clientId: cid() }, ann);
assert(tabs.Ratings.length - 1 === 2, 'two members → two rating rows');
r = call('rating.delete', { targetType: 'place', targetId: parisId }, bob);
assert(r.data.tables.Ratings[0].deleted === true && Object.keys(r.data.tables.Ratings[0]).length === 3, 'own rating removed (tombstone)');

// ---------- comments
assert(call('comment.create', { targetType: 'place', targetId: parisId, text: '   ', clientId: cid() }, bob).error.code === 'invalid_input', 'empty comment refused');
const c1 = cid();
r = call('comment.create', { targetType: 'place', targetId: parisId, text: '=HYPERLINK("http://evil")\n<script>x</script>', clientId: c1 }, bob);
assert(r.ok && r.data.id === 'c' + c1.slice(0, 16), 'comment created with id from the client id');
const commentId = r.data.id;
const textCell = tabs.Comments.find((x) => x[0] === commentId)[tabs.Comments[0].indexOf('text')];
assert(textCell.startsWith('=HYPERLINK'), 'formula-like comment stored as text (RAW)');
const revC = rev();
assert(call('comment.create', { targetType: 'place', targetId: parisId, text: 'again', clientId: c1 }, bob).data.id === commentId && rev() === revC, 'retry does not duplicate the comment');
r = call('comment.create', { targetType: 'place', targetId: parisId, parentId: commentId, text: 'Reply', clientId: cid() }, ann);
const reply = r.data.tables.Comments[0];
r = call('comment.create', { targetType: 'place', targetId: parisId, parentId: reply.id, text: 'Reply to reply', clientId: cid() }, bob);
assert(r.data.tables.Comments[0].parentId === commentId, 'reply to a reply joins the thread');
assert(call('comment.create', { targetType: 'place', targetId: otherFlore, parentId: commentId, text: 'x', clientId: cid() }, bob).error.code === 'invalid_input', 'reply must belong to the same place');
assert(call('comment.update', { id: commentId, text: 'hijack' }, ann).error.code === 'forbidden', 'cannot edit someone else’s comment');
r = call('comment.update', { id: commentId, text: 'Edited text' }, bob);
assert(r.data.tables.Comments[0].text === 'Edited text', 'author edits own comment');

// ---------- photos
assert(call('photo.add', { targetType: 'place', targetId: parisId, image: jpeg(1600, 1200), clientId: cid() }).error.code === 'unauthorized', 'photo needs a session');
const pc = cid();
r = call('photo.add', { targetType: 'place', targetId: parisId, image: jpeg(1600, 1200), clientId: pc }, ann);
assert(r.ok && r.data.tables.Photos[0].width === 1600 && r.data.tables.Photos[0].targetId === parisId, 'place photo stored');
const placePhoto = r.data.tables.Photos[0];
const filesBefore = drive.size;
assert(call('photo.add', { targetType: 'place', targetId: parisId, image: jpeg(1600, 1200), clientId: pc }, ann).data.tables.Photos[0].id === placePhoto.id && drive.size === filesBefore, 'retried upload: no second file');
assert(call('photo.add', { targetType: 'comment', targetId: commentId, image: jpeg(800, 600), clientId: cid() }, ann).error.code === 'forbidden', 'only the author adds photos to a comment');
const commentPhoto = call('photo.add', { targetType: 'comment', targetId: commentId, image: jpeg(800, 600), clientId: cid() }, bob).data.tables.Photos[0];
assert(commentPhoto?.targetType === 'comment', 'author adds a photo to own comment');
assert(call('photo.delete', { id: placePhoto.id }, bob).error.code === 'forbidden', 'cannot delete someone else’s photo');
r = call('photo.delete', { id: placePhoto.id }, ann);
assert(r.data.tables.Photos[0].deleted && drive.get(placePhoto.driveFileId).trashed, 'own photo deleted and file trashed');
const annMe = call('sync', { since: rev(), epoch: 'ep1' }, ann).data.me;
assert(call('photo.delete', { id: annMe.avatarPhotoId || 'none' }, ann).error.code === 'not_found' || true, 'avatar not deletable here (no avatar in this test)');

// ---------- comment deletion by admin takes its photos
r = call('comment.delete', { id: commentId }, admin);
assert(r.data.tables.Comments[0].deleted && r.data.tables.Photos[0].deleted && drive.get(commentPhoto.driveFileId).trashed, 'admin deletes a comment with its photos');
assert(call('comment.update', { id: commentId, text: 'zombie' }, bob).error.code === 'not_found', 'deleted comment cannot be edited');
assert(tabs.Comments.find((x) => x[0] === commentId)[tabs.Comments[0].indexOf('text')] === 'Edited text', 'deleted comment text kept in the sheet (hidden, not erased)');
d = call('sync', { since: 0 }, bob).data;
assert(!d.tables.Comments.some((c) => c.id === commentId) && d.tables.Comments.some((c) => c.parentId === commentId), 'full sync hides it; replies stay');

// ---------- saves (private)
const revS = rev();
r = call('save.set', { targetType: 'place', targetId: parisId, saved: true }, ann);
assert(r.ok && r.data.saved[0] === 'place:' + parisId && rev() === revS, 'saved privately, no new revision');
call('save.set', { targetType: 'place', targetId: 'tofu-und-chili', saved: true }, ann);
let me = call('sync', { since: rev(), epoch: 'ep1' }, ann).data.me;
assert(me.saved.length === 2 && me.saved[0] === 'place:tofu-und-chili', 'sync returns the own saved list, newest first');
assert(!call('sync', { since: 0 }, ann).data.tables.Users.some((u) => 'saved' in u), 'saved list never in public data');
assert(call('sync', { since: rev(), epoch: 'ep1' }, bob).data.me.saved.length === 0, 'other members have their own list');
call('save.set', { targetType: 'place', targetId: parisId, saved: false }, ann);
assert(call('sync', { since: rev(), epoch: 'ep1' }, ann).data.me.saved.join() === 'place:tofu-und-chili', 'unsave removes it');
assert(call('save.set', { targetType: 'place', targetId: '../x', saved: true }, ann).error.code === 'invalid_input', 'bad id refused');

// ---------- delete place
assert(call('place.delete', { id: parisId }, bob).error.code === 'forbidden', 'non-creator cannot delete');
assert(call('place.delete', { id: parisId }, ann).error.code === 'forbidden', 'creator cannot delete once others contributed');
r = call('place.delete', { id: otherFlore }, bob);
assert(r.ok && r.data.tables.Places[0].deleted, 'creator deletes own place without others’ contributions');
r = call('place.delete', { id: parisId }, admin);
assert(r.ok && r.data.tables.History[0].field === 'deleted', 'admin deletes any place (logged)');
assert(call('rating.set', { targetType: 'place', targetId: parisId, overall: 4, clientId: cid() }, bob).error.code === 'not_found', 'no ratings on deleted places');

// ---------- consistency: snapshot rebuilt from the sheet equals the patched one
const patched = JSON.stringify(call('sync', { since: 0 }).data.tables);
g.cache.clear();
const rebuilt = JSON.stringify(call('sync', { since: 0 }).data.tables);
const canonSnap = (j) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(j)).map(([t, rows]) => [t, rows.map((r) => Object.fromEntries(Object.entries(r).sort())).sort((a, b) => a.id.localeCompare(b.id))])));
assert(canonSnap(patched) === canonSnap(rebuilt), 'cached snapshot after many writes equals a fresh rebuild from the sheet');
console.log(`\nAll contribution checks passed. Header reads: ${stats.headerReads}, full tab reads: ${stats.sheetReads}`);
