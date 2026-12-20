// place.importPictures: website scan (meta, structured data, img/srcset, backgrounds, script links, subpages),
// Wikipedia, AI-given links for the place and its dishes, checks (type, size, shape, names), content dedupe,
// limits, URL safety; place texts (hours, note), wiki and diet estimate; photo.add source.
import { createGas, assert } from './gas-mock.mjs';
import { randomUUID } from 'node:crypto';

const g = createGas();
const { mails, post, run, web, fetched, tabs, drive, stats } = g;
run('ensureAdminUser_(); importSeedPlaces_();');
const call = (action, args = {}, token) => post({ action, args, token });
const cid = () => randomUUID().replace(/-/g, '');
const codeIn = (mail) => /\n(\d{3}) (\d{3})\n/.exec(mail.body)?.slice(1).join('');
call('auth.request', { email: 'admin@example.com' });
const token = call('auth.verifyCode', { email: 'admin@example.com', code: codeIn(mails[mails.length - 1]) }).data.token;
assert(!!token, 'signed in');

// ---------- picture bytes
let seed = 1;
const filler = (n) => Array.from({ length: n }, (_, i) => (i * 7 + seed) & 0x7f);
function jpeg(w, h, kb = 20) {
  seed++;
  const b = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const pad = kb * 1024;
  for (let left = pad; left > 0; left -= 60000) {
    const n = Math.min(left, 60000);
    b.push(0xff, 0xfe, (n + 2) >> 8, (n + 2) & 0xff, ...filler(n));
  }
  b.push(0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9);
  return b;
}
function png(w, h, kb = 20) {
  seed++;
  const be = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be(w), ...be(h), 8, 2, 0, 0, 0, ...filler(kb * 1024)];
}
function webp(w, h, kb = 20) {
  seed++;
  const le3 = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
  return [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0, 0, 0, 0, ...le3(w - 1), ...le3(h - 1), ...filler(kb * 1024)];
}
const gif = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, ...filler(20000)];
const pic = (bytes) => ({ headers: { 'Content-Type': 'image/jpeg' }, body: bytes });
const html = (body, head = '') => ({ headers: { 'Content-Type': 'text/html; charset=utf-8' }, body: `<!doctype html><html><head>${head}</head><body>${body}</body></html>` });

// ---------- a place with a website and a menu
const PLACE = 'tofu-und-chili';
let r = call('place.update', { id: PLACE, changes: { website: 'https://tofu.example/' } }, token);
assert(r.ok, 'website set');
r = call('menu.import', { placeId: PLACE, clientId: cid(), menu: { method: 'web', currency: 'EUR' }, dishes: [{ nameOrig: 'Mapo Tofu', price: 13.9 }, { nameOrig: 'Dan Dan Mian', price: 12.5 }] }, token);
assert(r.ok, 'menu imported');

// Home page: redirect first, then every kind of picture link.
const og = jpeg(1600, 900);
web['https://tofu.example/'] = { code: 301, headers: { Location: 'https://www.tofu.example/de/' } };
web['https://www.tofu.example/de/'] = html(`
  <nav><a href="/de/galerie">Galerie</a> <a href="speisekarte.html">Speisekarte</a> <a href="/impressum">Impressum</a>
   <a href="https://other.example/gallery">Gallery elsewhere</a> <a href="mailto:x@tofu.example">Mail</a></nav>
  <img src="/img/logo.png" alt="Tofu und Chili">
  <img src="/img/tiny.jpg">
  <img src="/img/strip.jpg">
  <img src="/img/anim.gif">
  <img srcset="/img/room-480.jpg 480w, /img/room-1600.jpg 1600w" src="/img/room-480.jpg">
  <img data-src="/wp-content/uploads/dining-300x200.jpg" src="data:image/gif;base64,R0lGOD">
  <div style="background-image: url('/img/terrace.webp')"></div>
  <img src="https://10.0.0.5/inside.jpg"> <img src="javascript:alert(1).jpg">
  <script>var gallery = {"items":[{"src":"https:\\/\\/static.wixstatic.com\\/media\\/abc_def.jpg\\/v1\\/fill\\/w_300,h_200\\/abc_def.jpg"}]};</script>
  <script type="application/ld+json">{"@type":"Restaurant","logo":"https://www.tofu.example/img/brand.jpg","image":["https://www.tofu.example/img/ld.png"]}</script>`,
  `<meta property="og:image" content="/img/og.jpg?v=2&amp;w=1600"><meta name="twitter:image" content="/img/og.jpg?v=2&amp;w=1600">`);
web['https://www.tofu.example/img/og.jpg?v=2&w=1600'] = pic(og);
web['https://www.tofu.example/img/logo.png'] = pic(png(1200, 800));
web['https://www.tofu.example/img/tiny.jpg'] = pic(jpeg(120, 90));
web['https://www.tofu.example/img/strip.jpg'] = pic(jpeg(2400, 300));
web['https://www.tofu.example/img/anim.gif'] = pic(gif);
web['https://www.tofu.example/img/room-1600.jpg'] = pic(jpeg(1600, 1067));
web['https://www.tofu.example/wp-content/uploads/dining.jpg'] = pic(jpeg(1200, 800));
web['https://www.tofu.example/img/terrace.webp'] = pic(webp(1400, 933));
web['https://static.wixstatic.com/media/abc_def.jpg'] = pic(jpeg(1000, 1000));
web['https://www.tofu.example/img/ld.png'] = pic(png(800, 600));
web['https://www.tofu.example/de/galerie'] = html(`<img src="/img/g1.jpg"><img src="/img/g-copy.jpg"><img src="/img/fake.jpg"><img src="/img/small-bytes.jpg">`);
web['https://www.tofu.example/img/g1.jpg'] = pic(jpeg(2000, 1333));
web['https://www.tofu.example/img/g-copy.jpg'] = pic(og); // same picture as og:image under another name
web['https://www.tofu.example/img/fake.jpg'] = html('<script>alert(1)</script>' + 'x'.repeat(30000));
web['https://www.tofu.example/img/small-bytes.jpg'] = pic(jpeg(800, 600, 2));
web['https://www.tofu.example/de/speisekarte.html'] = html(`<img src="/img/menu-dish.jpg">`);
web['https://www.tofu.example/img/menu-dish.jpg'] = pic(jpeg(900, 600));
// Wikipedia and AI-given pictures
const wikiApi = (title) => 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=1600&titles=' + encodeURIComponent(title);
web[wikiApi('Tofu und Chili')] = { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: { pages: [{ title: 'Tofu und Chili', thumbnail: { source: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1a/Tofu.jpg/1600px-Tofu.jpg' } }] } }) };
web['https://upload.wikimedia.org/wikipedia/commons/thumb/1/1a/Tofu.jpg/1600px-Tofu.jpg'] = pic(jpeg(1600, 1200));
web['https://cdn.tofu.example/front.jpg'] = pic(jpeg(1280, 960));
web['https://cdn.tofu.example/mapo.jpg'] = pic(jpeg(1000, 750));
web['https://cdn.tofu.example/mapo-2.jpg'] = pic(jpeg(1000, 750));
web['https://cdn.tofu.example/dandan.png'] = pic(png(900, 900));
web['https://cdn.tofu.example/ghost.jpg'] = pic(jpeg(1000, 750));

const before = fetched.length;
r = call('place.importPictures', {
  placeId: PLACE, wiki: 'Tofu_und_Chili',
  pictures: [
    { url: 'https://cdn.tofu.example/front.jpg' },
    { url: 'https://cdn.tofu.example/mapo.jpg', dish: 'Mapo Tofu' },
    { url: 'https://cdn.tofu.example/mapo-2.jpg', dish: 'mapo-tofu' }, // second picture of the same dish
    { url: 'https://cdn.tofu.example/dandan.png', dish: 'dan-dan-mian' },
    { url: 'https://cdn.tofu.example/ghost.jpg', dish: 'Not on the menu' },
    { url: 'http://127.0.0.1/x.jpg' }, { url: 'data:image/jpeg;base64,AAAA' }, { nope: 1 }, 'x',
  ],
}, token);
assert(r.ok, 'import ran: ' + JSON.stringify(r.error || { added: r.data.added, found: r.data.found }));
const urls = fetched.slice(before).map((f) => f.url);
assert(fetched.slice(before).every((f) => f.opts.followRedirects === false && f.opts.validateHttpsCertificates === true), 'redirects followed by hand, certificates checked');
assert(stats.fetchAll >= 2, `downloads in parallel batches (${stats.fetchAll})`);
assert(!urls.some((u) => /10\.0\.0\.5|127\.0\.0\.1|other\.example|impressum|logo|brand|ghost/.test(u)), 'never fetched: IP addresses, other sites, unrelated pages, logos, pictures for unknown dishes');
assert(urls.includes('https://www.tofu.example/de/galerie') && urls.includes('https://www.tofu.example/de/speisekarte.html'), 'gallery and menu pages scanned');
assert(!urls.includes('https://www.tofu.example/img/room-480.jpg') && urls.includes('https://www.tofu.example/img/room-1600.jpg'), 'largest srcset entry taken');
assert(urls.includes('https://static.wixstatic.com/media/abc_def.jpg') && urls.includes('https://www.tofu.example/wp-content/uploads/dining.jpg'), 'thumbnail links upgraded to full size (Wix, WordPress)');

const photos = r.data.tables.Photos;
const placePics = photos.filter((p) => p.targetType === 'place');
const dishPics = photos.filter((p) => p.targetType === 'dish');
const srcs = placePics.map((p) => p.source);
assert(placePics.length === 8, `at most 8 restaurant pictures (${placePics.length})`);
assert(placePics[0].source === 'https://cdn.tofu.example/' && placePics[1].source.startsWith('https://en.wikipedia.org/wiki/Tofu_und_Chili'), 'AI-given picture first, then Wikipedia (credited with the article)');
assert(placePics[2].width === 2000 && placePics.slice(2).every((p, i, a) => !i || a[i - 1].width * a[i - 1].height >= p.width * p.height), 'website pictures biggest first');
assert(srcs.includes('https://www.tofu.example/de/galerie') && srcs.includes('https://www.tofu.example/de/'), 'credited with the page they were found on');
assert(placePics.every((p) => p.width >= 250 && p.height >= 250 && Math.max(p.width, p.height) / Math.min(p.width, p.height) <= 3.2), 'no tiny pictures, no strips');
assert(new Set(photos.map((p) => p.hash)).size === photos.length && photos.every((p) => /^[0-9a-f]{16}$/.test(p.hash)), 'each picture once (content hash)');
assert(dishPics.length === 2 && dishPics.some((p) => p.targetId === PLACE + '.mapo-tofu' && p.source === 'https://cdn.tofu.example/') && dishPics.some((p) => p.targetId === PLACE + '.dan-dan-mian'), 'dish pictures by original name or key, one per dish');
const files = photos.map((p) => drive.get(p.driveFileId));
assert(files.every((f) => f.parents[0] === 'folder1' && f.perms.length === 1 && f.perms[0].type === 'anyone'), 'stored in the photo folder, readable by link');
const mimes = new Set(files.map((f) => f.mimeType));
assert(mimes.has('image/png') && mimes.has('image/webp') && mimes.has('image/jpeg') && files.every((f) => f.blob.type === f.mimeType), 'stored with their real type (JPEG, PNG, WebP)');
assert(r.data.added === photos.length && r.data.found > photos.length, `result counts (added ${r.data.added}, found ${r.data.found})`);

// Again: everything already there.
r = call('place.importPictures', { placeId: PLACE, wiki: 'Tofu und Chili', pictures: [{ url: 'https://cdn.tofu.example/front.jpg' }] }, token);
const left = (tabs.Photos.length - 1) - photos.length;
assert(r.ok && r.data.added === left && left <= 8, `a second run only adds pictures not stored yet (${left})`);
r = call('place.importPictures', { placeId: PLACE, wiki: 'Tofu und Chili' }, token);
assert(r.ok && r.data.added === 0, 'third run adds nothing');

// Place without website, AI links only; scan off; unreachable hosts in the same batch.
const OTHER = tabs.Places[2][tabs.Places[0].indexOf('id')];
web['https://ok.example/a.jpg'] = pic(jpeg(900, 700));
r = call('place.importPictures', { placeId: OTHER, scan: false, pictures: [{ url: 'https://down.example/a.jpg' }, { url: 'https://ok.example/a.jpg' }] }, token);
assert(r.ok && r.data.added === 1, 'one unreachable host does not spoil the batch');
web['https://hop.example/a.jpg'] = { code: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } };
r = call('place.importPictures', { placeId: OTHER, scan: false, pictures: [{ url: 'https://hop.example/a.jpg' }] }, token);
assert(r.ok && r.data.added === 0 && !fetched.some((f) => f.url.includes('169.254')), 'redirect to an IP address is not followed');

// Permissions, unknown places, rate limit.
assert(call('place.importPictures', { placeId: PLACE }).error?.code === 'unauthorized', 'members only');
assert(call('place.importPictures', { placeId: 'nope' }, token).error?.code === 'not_found', 'unknown place');
let limited = false;
for (let i = 0; i < 25 && !limited; i++) limited = call('place.importPictures', { placeId: OTHER, scan: false }, token).error?.code === 'rate_limited';
assert(limited, 'rate-limited per member');

// ---------- place texts, wiki, diet estimate
const c = cid();
r = call('place.create', { clientId: c, lang: 'en', place: { name: 'Café Test', lat: 48.2, lng: 16.37, wiki: 'Café_Test', hours: { de: 'Mo–Fr 8–18', en: 'Mon–Fri 8am–6pm' }, note: 'Nice garden', dietEstimate: { vegan: 3, keto: 5, halal: '' } } }, token);
let p = r.data?.tables?.Places?.[0];
assert(r.ok && p.wiki === 'Café Test' && p.hours.en === 'Mon–Fri 8am–6pm' && p.hours.de === 'Mo–Fr 8–18' && p.note.en === 'Nice garden' && JSON.stringify(p.dietEstimate) === '{"vegan":3}', 'create: wiki title, bilingual hours, note in the writer’s language, diet estimate (unknown diets dropped)');
r = call('place.update', { id: r.data.id, lang: 'de', changes: { hours: 'Täglich 9–22', note: { de: 'Schöner Garten', en: 'Nice garden' }, wiki: '' } }, token);
p = r.data.tables.Places[0];
assert(r.ok && JSON.stringify(p.hours) === '{"de":"Täglich 9–22"}' && p.note.de === 'Schöner Garten' && !p.wiki, 'update: hours, both note languages, wiki cleared');
assert(r.data.tables.History.map((h) => h.field).sort().join() === 'hours,note,wiki', 'each change in History');
assert(call('place.update', { id: p.id, changes: { dietEstimate: { vegan: 9 } } }, token).error?.code === 'invalid_input', 'diet estimate is 1–5');
assert(call('place.update', { id: p.id, changes: { hours: 'x'.repeat(301) } }, token).error?.code === 'invalid_input', 'hours are limited in length');

// ---------- photo.add keeps the source; bad sources refused
const b64 = Buffer.from(jpeg(800, 600, 1)).toString('base64');
r = call('photo.add', { targetType: 'place', targetId: PLACE, image: b64, clientId: cid(), source: 'https://www.tofu.example/de/' }, token);
assert(r.ok && r.data.tables.Photos[0].source === 'https://www.tofu.example/de/', 'photo.add stores the source');
r = call('photo.add', { targetType: 'place', targetId: PLACE, image: b64, clientId: cid(), source: 'javascript:alert(1)' }, token);
assert(r.error?.code === 'invalid_input', 'photo.add refuses a bad source');
console.log('\nAll picture checks passed.');
