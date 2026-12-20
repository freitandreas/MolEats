/**
 * MolEats backend – pictures from the web for a restaurant and its dishes (place.importPictures).
 *
 * Candidate links come from three places:
 *  1. the member's AI answer: picture links the assistant saw on the restaurant's pages, for the
 *     restaurant or for one of its dishes;
 *  2. the restaurant's English Wikipedia article (its free-licensed page image);
 *  3. a scan of the restaurant's website and up to two of its gallery/menu pages: the link preview
 *     picture, structured data, <img>/srcset/<picture>, background images, and picture links inside
 *     scripts (sites built in the browser, e.g. Wix, keep their pictures there).
 * Every picture is downloaded here and checked: a real JPEG, PNG or WebP (by its first bytes), big
 * enough and not a strip, no icon/logo by its name, not one the place already has (content hash).
 * The pictures are stored in the app's Drive folder like member photos, credited with the page they
 * came from (Photos.source). Only pictures are stored, never page content. Members only, rate-limited.
 */

var WEB_MAX_HTML_CHARS = 800000;
var WEB_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
var WEB_MIN_IMAGE_BYTES = 12 * 1024;
var WEB_MAX_REDIRECTS = 5;
var PICTURE_IMPORTS_PER_USER_PER_HOUR = 20;
var PICTURES_PER_IMPORT = 8;        // of the restaurant
var DISH_PICTURES_PER_IMPORT = 30;  // one per dish
var PICTURE_DOWNLOADS = 30;         // candidates downloaded per import
var SCAN_SUBPAGES = 2;

/** Candidate groups, best first. */
var PIC_GIVEN = 0;
var PIC_WIKI = 1;
var PIC_PREVIEW = 2;  // og:image, structured data
var PIC_PAGE = 3;     // <img>, srcset, backgrounds
var PIC_SCRIPT = 4;   // links found anywhere in the page text

/**
 * {placeId, pictures?: [{url, dish?: key or original name}], wiki?: title, scan?: boolean (default true)}
 * → {rev, epoch, tables: {Photos}, added, found}
 */
function actionPlaceImportPictures_(args, ctx) {
  var user = requireUser_(ctx);
  var pre = snapshotNow_();
  var place = liveTarget_(pre, 'place', args.placeId, ['place']);
  limitPerHour_('pictures:' + user.id, PICTURE_IMPORTS_PER_USER_PER_HOUR);

  var cands = [];
  var seen = {};
  var add = function (url, page, dishRef, group) {
    var u = cleanWebUrl_(url);
    if (!u || badPictureName_(u)) return;
    var key = pictureKey_(u);
    if (seen[key]) return;
    seen[key] = true;
    cands.push({ url: u, page: page, dishRef: dishRef || '', group: group, i: cands.length });
  };

  var given = Array.isArray(args.pictures) ? args.pictures.slice(0, 80) : [];
  given.forEach(function (p) {
    if (!p || typeof p.url !== 'string') return;
    var ref = '';
    if (p.dish != null) {
      var dish = findDish_(pre, place.id, String(p.dish));
      if (!dish) return;
      ref = place.id + '.' + dish.key;
    }
    add(p.url, siteOf_(p.url), ref, PIC_GIVEN);
  });
  var wiki = cleanWikiTitle_(args.wiki) || place.wiki || '';
  if (wiki) {
    var w = wikipediaPicture_(wiki);
    if (w) add(w.url, w.page, '', PIC_WIKI);
  }
  if (args.scan !== false && place.website) {
    scanWebsite_(place.website).forEach(function (p) { add(p.url, p.page, '', p.group); });
  }

  cands.sort(function (a, b) { return a.group - b.group || a.i - b.i; });
  var picked = cands.slice(0, PICTURE_DOWNLOADS);
  var known = {};
  snapRows_(pre, 'Photos').forEach(function (ph) {
    if (!ph.deleted && ph.hash && (ph.targetId === place.id || String(ph.targetId).indexOf(place.id + '.') === 0)) known[ph.hash] = true;
  });
  var got = fetchAllFollowing_(picked.map(function (c) { return c.url; }), 'image/webp,image/jpeg,image/png;q=0.9,image/*;q=0.5');
  var good = [];
  picked.forEach(function (c, k) {
    var res = got[k];
    if (!res) return;
    var bytes = res.response.getContent();
    if (bytes.length < WEB_MIN_IMAGE_BYTES || bytes.length > WEB_MAX_IMAGE_BYTES) return;
    var info = imageInfo_(bytes);
    if (!info || !goodPictureShape_(info)) return;
    var hash = bytesHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes)).slice(0, 16);
    if (known[hash]) return;
    known[hash] = true;
    good.push({ c: c, bytes: bytes, info: info, hash: hash });
  });

  // Restaurant pictures: given and Wikipedia first, then the biggest from the website.
  var forPlace = good.filter(function (g) { return !g.c.dishRef; });
  forPlace.sort(function (a, b) {
    var ga = Math.min(a.c.group, PIC_PREVIEW);
    var gb = Math.min(b.c.group, PIC_PREVIEW);
    if (ga !== gb) return ga - gb;
    if (ga < PIC_PREVIEW) return a.c.i - b.c.i;
    return b.info.width * b.info.height - a.info.width * a.info.height;
  });
  var dishDone = {};
  var forDishes = good.filter(function (g) {
    if (!g.c.dishRef || dishDone[g.c.dishRef]) return false;
    dishDone[g.c.dishRef] = true;
    return true;
  });
  var chosen = forPlace.slice(0, PICTURES_PER_IMPORT).concat(forDishes.slice(0, DISH_PICTURES_PER_IMPORT));
  if (!chosen.length) return writeResult_({ rev: getState_().rev, written: {} }, { added: 0, found: cands.length });

  var stored = [];
  try {
    chosen.forEach(function (g) {
      var target = g.c.dishRef ? 'dish' : 'place';
      var id = newPhotoId_();
      var ext = g.info.mime.split('/')[1].replace('jpeg', 'jpg');
      var fileId = storePhotoFile_({ bytes: g.bytes }, target + '-' + (g.c.dishRef || place.id) + '-' + id + '.' + ext, g.info.mime);
      stored.push({ id: id, fileId: fileId, g: g, target: target });
    });
    var res = transact_(function (rev) {
      var snap = snapshotNow_();
      liveTarget_(snap, 'place', place.id, ['place']);
      var now = nowIso_();
      var rows = stored.map(function (s) {
        return {
          id: s.id, rev: rev, targetType: s.target, targetId: s.g.c.dishRef || place.id, driveFileId: s.fileId,
          width: s.g.info.width, height: s.g.info.height, source: s.g.c.page, hash: s.g.hash,
          createdAt: now, createdBy: user.id, updatedAt: now, updatedBy: user.id, deleted: false
        };
      });
      appendRows_('Photos', rows);
      return { Photos: rows };
    });
    return writeResult_(res, { added: stored.length, found: cands.length });
  } catch (e) {
    stored.forEach(function (s) { trashPhotoFile_(s.fileId); });
    throw e;
  }
}

/** A live dish of the place by key, or by its original name (as the AI answer gives it). */
function findDish_(snap, placeId, keyOrName) {
  var dishes = snapRows_(snap, 'Dishes').filter(function (r) { return !r.deleted && r.placeId === placeId; });
  var byKey = dishes.filter(function (r) { return r.key === keyOrName; })[0];
  if (byKey) return byKey;
  var name = keyOrName.trim().toLowerCase();
  return dishes.filter(function (r) { return String(r.nameOrig || '').trim().toLowerCase() === name; })[0] || null;
}

/** Credit for a picture given by link: the site's home page. */
function siteOf_(url) {
  var m = /^(https?:\/\/[^\/?#]+)/i.exec(String(url || ''));
  return m ? m[1].toLowerCase() + '/' : '';
}

/** Free-licensed page image of an English Wikipedia article: {url, page} or null. */
function wikipediaPicture_(title) {
  var api = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1' +
    '&prop=pageimages&piprop=thumbnail&pithumbsize=1600&titles=' + encodeURIComponent(title);
  try {
    var res = fetchFollowing_(api, 'application/json');
    if (!res) return null;
    var page = ((JSON.parse(res.response.getContentText()).query || {}).pages || [])[0];
    var src = page && page.thumbnail && page.thumbnail.source;
    if (!src || !/^https:\/\/upload\.wikimedia\.org\//.test(src)) return null;
    return { url: src, page: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(page.title.replace(/ /g, '_')) };
  } catch (e) {
    return null;
  }
}

/* ---------- website scan ---------- */

/** Picture candidates of a website: its home page and up to SCAN_SUBPAGES gallery/menu pages. */
function scanWebsite_(url) {
  var start = cleanWebUrl_(url);
  if (!start) return [];
  var home = fetchPage_(start);
  if (!home) return [];
  var out = pagePictures_(home.html, home.url);
  var links = subpageLinks_(home.html, home.url).slice(0, SCAN_SUBPAGES);
  if (links.length) {
    var pages = fetchAllFollowing_(links, 'text/html,application/xhtml+xml');
    pages.forEach(function (p) {
      if (!p || headerValue_(p.response.getAllHeaders(), 'content-type').toLowerCase().indexOf('html') === -1) return;
      out = out.concat(pagePictures_(p.response.getContentText().slice(0, WEB_MAX_HTML_CHARS), p.url));
    });
  }
  return out;
}

function fetchPage_(url) {
  var page = fetchFollowing_(url, 'text/html,application/xhtml+xml');
  if (!page) return null;
  if (headerValue_(page.headers, 'content-type').toLowerCase().indexOf('html') === -1) return null;
  return { url: page.url, html: page.response.getContentText().slice(0, WEB_MAX_HTML_CHARS) };
}

/** [{url, page, group}] in page order, absolute and cleaned. */
function pagePictures_(html, pageUrl) {
  var out = [];
  var push = function (raw, group) {
    if (!raw || /^data:/i.test(raw)) return;
    var abs = cleanWebUrl_(upgradePictureUrl_(resolveUrl_(pageUrl, decodeEntities_(String(raw).trim()))));
    if (abs && looksLikePicture_(abs)) out.push({ url: abs, page: pageUrl, group: group });
  };
  var head = /<head[\s>][\s\S]*?<\/head>/i.exec(html);
  ((head ? head[0] : html).match(/<meta\b[^>]*>/gi) || []).forEach(function (tag) {
    var key = (attr_(tag, 'property') || attr_(tag, 'name') || attr_(tag, 'itemprop')).toLowerCase();
    if (/^(og:image(:secure_url|:url)?|twitter:image(:src)?|image|thumbnailurl)$/.test(key)) push(attr_(tag, 'content'), PIC_PREVIEW);
  });
  (html.match(/<link\b[^>]*>/gi) || []).forEach(function (tag) {
    if (attr_(tag, 'rel').toLowerCase() === 'image_src') push(attr_(tag, 'href'), PIC_PREVIEW);
  });
  (html.match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) || []).forEach(function (block) {
    try {
      jsonLdImages_(JSON.parse(block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '')), 0).forEach(function (u) { push(u, PIC_PREVIEW); });
    } catch (e) { /* broken structured data */ }
  });
  (html.match(/<(img|source)\b[^>]*>/gi) || []).forEach(function (tag) {
    var set = attr_(tag, 'data-srcset') || attr_(tag, 'srcset') || attr_(tag, 'data-lazy-srcset');
    var best = set ? largestInSrcset_(set) : '';
    push(best || attr_(tag, 'data-src') || attr_(tag, 'data-lazy-src') || attr_(tag, 'data-original') || attr_(tag, 'src'), PIC_PAGE);
  });
  (html.match(/url\(\s*['"]?[^'")]+['"]?\s*\)/gi) || []).forEach(function (m) {
    push(m.replace(/^url\(\s*['"]?|['"]?\s*\)$/gi, ''), PIC_PAGE);
  });
  var text = html.replace(/\\\//g, '/').replace(/\\u002[fF]/g, '/')
    .replace(/"logo"\s*:\s*("[^"]*"|\{[^{}]*\})/gi, ''); // structured data names the logo
  (text.match(/https?:\/\/[^\s"'<>()\\]+?\.(?:jpe?g|png|webp)(?:\?[^\s"'<>()\\]*)?(?=[\s"'<>()\\,]|$)/gi) || []).forEach(function (u) {
    push(u, PIC_SCRIPT);
  });
  return out;
}

/** Picture links in schema.org data ("logo" is skipped). */
function jsonLdImages_(v, depth) {
  if (!v || depth > 6) return [];
  if (Array.isArray(v)) return v.reduce(function (a, x) { return a.concat(jsonLdImages_(x, depth + 1)); }, []);
  if (typeof v !== 'object') return [];
  var out = [];
  Object.keys(v).forEach(function (k) {
    var x = v[k];
    if (k === 'image' || k === 'photo' || k === 'contentUrl') {
      [].concat(x).forEach(function (y) {
        if (typeof y === 'string') out.push(y);
        else if (y && typeof y === 'object' && typeof (y.contentUrl || y.url) === 'string') out.push(y.contentUrl || y.url);
      });
    } else if (k !== 'logo' && x && typeof x === 'object') {
      out = out.concat(jsonLdImages_(x, depth + 1));
    }
  });
  return out;
}

function largestInSrcset_(set) {
  var best = '';
  var bestW = -1;
  set.split(/,\s+/).forEach(function (part) {
    var m = /^\s*(\S+)(?:\s+(\d+(?:\.\d+)?)([wx]))?\s*$/.exec(part);
    if (!m) return;
    var w = m[2] ? Number(m[2]) * (m[3] === 'x' ? 1000 : 1) : 0;
    if (w > bestW) { bestW = w; best = m[1]; }
  });
  return best;
}

/** Full-size versions of common thumbnail links (WordPress "-300x200", Wix "/v1/fill/…"). */
function upgradePictureUrl_(url) {
  var wix = /^(https:\/\/static\.wixstatic\.com\/media\/[^\/?#]+?\.(?:jpe?g|png|webp))\/v1\/.*/i.exec(url);
  if (wix) return wix[1];
  return url.replace(/-(\d{2,3})x(\d{2,3})(\.(?:jpe?g|png|webp))(\?|$)/i, '$3$4');
}

/** Has a picture extension, or sits on a typical image path. */
function looksLikePicture_(url) {
  var path = url.replace(/[?#].*$/, '').toLowerCase();
  if (/\.(svg|gif|ico|avif|bmp|tiff?|pdf|js|css|html?|php)$/.test(path)) return false;
  if (/\.(jpe?g|png|webp)$/.test(path)) return true;
  return /(images?|img|media|photos?|uploads?|cdn)/.test(path) || /\b(format|fm)=(jpe?g|png|webp)\b/i.test(url);
}

/** Icons, logos, payment marks, tracking pixels… judged by the file name. */
function badPictureName_(url) {
  var file = url.replace(/[?#].*$/, '').split('/').pop().toLowerCase();
  var words = file.replace(/\.[a-z0-9]+$/, '').split(/[^a-z]+/);
  var bad = ['logo', 'logos', 'icon', 'icons', 'favicon', 'sprite', 'badge', 'flag', 'flags', 'payment', 'placeholder',
    'loader', 'loading', 'spinner', 'avatar', 'button', 'btn', 'arrow', 'social', 'facebook', 'fb', 'instagram', 'insta',
    'twitter', 'tripadvisor', 'google', 'appstore', 'playstore', 'apple', 'android', 'qr', 'qrcode', 'cookie', 'pixel',
    'blank', 'transparent', 'spacer', 'map', 'maps', 'visa', 'mastercard', 'paypal', 'falstaff', 'gault', 'certificate'];
  return words.some(function (w) { return bad.indexOf(w) !== -1; });
}

/** Same picture in another size counts once. */
function pictureKey_(url) {
  return upgradePictureUrl_(url).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\?.*$/, '');
}

/** Links to the site's own gallery, menu or about pages, best first. */
function subpageLinks_(html, pageUrl) {
  var host = (/^https?:\/\/([^\/?#]+)/i.exec(pageUrl) || [])[1] || '';
  var bare = host.toLowerCase().replace(/^www\./, '');
  var self = pageUrl.replace(/#.*$/, '').replace(/\/$/, '');
  var scored = [];
  var seen = {};
  (html.match(/<a\b[^>]*>[\s\S]{0,200}?<\/a>/gi) || []).forEach(function (a) {
    var href = attr_(a, 'href');
    if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href) || /\.(pdf|jpe?g|png|zip)(\?|$)/i.test(href)) return;
    var abs = cleanWebUrl_(resolveUrl_(pageUrl, decodeEntities_(href)));
    if (!abs) return;
    var h = ((/^https?:\/\/([^\/?#]+)/i.exec(abs) || [])[1] || '').toLowerCase().replace(/^www\./, '');
    if (h !== bare) return;
    var key = abs.replace(/#.*$/, '').replace(/\/$/, '');
    if (seen[key] || key === self) return;
    var words = (href + ' ' + a.replace(/<[^>]+>/g, ' ')).toLowerCase();
    var score = /galer|gallery|fotos?\b|photos?\b|bilder|impression/.test(words) ? 3
      : /speise|menu|karte|essen|food|gerichte|dishes/.test(words) ? 2
      : /ambient|about|ueber|über|restaurant|lokal/.test(words) ? 1 : 0;
    if (!score) return;
    seen[key] = true;
    scored.push({ url: abs, score: score, i: scored.length });
  });
  scored.sort(function (a, b) { return b.score - a.score || a.i - b.i; });
  return scored.map(function (s) { return s.url; });
}

/* ---------- fetching ---------- */

/** http(s) URL to a public host name (no user info, no IP address, standard ports), or ''. */
function cleanWebUrl_(value) {
  var s = typeof value === 'string' ? value.trim() : '';
  if (!s || s.length > 500 || /[\s<>"'`\\]/.test(s)) return '';
  var m = /^(https?):\/\/([^\/?#]+)([^#]*)/i.exec(s);
  if (!m) return '';
  var authority = m[2];
  if (authority.indexOf('@') !== -1) return '';
  var hp = /^([a-z0-9.-]+)(?::(\d+))?$/i.exec(authority);
  if (!hp) return ''; // also rejects [IPv6] literals
  var host = hp[1].toLowerCase().replace(/\.$/, '');
  if (hp[2] && hp[2] !== '80' && hp[2] !== '443') return '';
  if (/^[\d.]+$/.test(host) || host.indexOf('.') === -1) return ''; // IPv4 literals, "localhost"
  if (/\.(local|internal|localhost|lan|home|corp)$/.test(host)) return '';
  return m[1].toLowerCase() + '://' + authority + (m[3] || '/');
}

/** One page or file, redirects followed and checked hop by hop: {url (final), headers, response} or null. */
function fetchFollowing_(url, accept) {
  var res = fetchAllFollowing_([url], accept)[0];
  return res ? { url: res.url, headers: res.response.getAllHeaders(), response: res.response } : null;
}

/**
 * Fetches many URLs in parallel (UrlFetchApp.fetchAll), following redirects itself so that every
 * hop is checked like the first. → per URL {url (final), response} for status 200, else null.
 */
function fetchAllFollowing_(urls, accept) {
  var out = urls.map(function () { return null; });
  var pending = urls.map(function (u, i) { return { i: i, url: u }; });
  for (var hop = 0; hop <= WEB_MAX_REDIRECTS && pending.length; hop++) {
    var reqs = pending.map(function (p) {
      return {
        url: p.url, followRedirects: false, muteHttpExceptions: true, validateHttpsCertificates: true,
        headers: { Accept: accept, 'Accept-Language': 'de,en;q=0.8' }
      };
    });
    var res = fetchAllSafe_(reqs);
    var next = [];
    pending.forEach(function (p, k) {
      var r = res[k];
      if (!r) return;
      var code = r.getResponseCode();
      if (code >= 300 && code < 400) {
        var to = cleanWebUrl_(resolveUrl_(p.url, headerValue_(r.getAllHeaders(), 'location')));
        if (to) next.push({ i: p.i, url: to });
      } else if (code === 200) {
        out[p.i] = { url: p.url, response: r };
      }
    });
    pending = next;
  }
  return out;
}

/** UrlFetchApp.fetchAll, but one unreachable host (which fails the whole batch) only costs its own response (null). */
function fetchAllSafe_(reqs) {
  if (!reqs.length) return [];
  try {
    return reqs.length === 1 ? [UrlFetchApp.fetch(reqs[0].url, reqs[0])] : UrlFetchApp.fetchAll(reqs);
  } catch (e) {
    if (reqs.length === 1) return [null];
    var half = Math.ceil(reqs.length / 2);
    return fetchAllSafe_(reqs.slice(0, half)).concat(fetchAllSafe_(reqs.slice(half)));
  }
}

function headerValue_(headers, name) {
  var want = name.toLowerCase();
  for (var k in headers) {
    if (k.toLowerCase() === want) {
      var v = headers[k];
      return String(Array.isArray(v) ? v[0] : v);
    }
  }
  return '';
}

function attr_(tag, name) {
  var m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]).trim() : '';
}

function decodeEntities_(s) {
  return s.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/** Resolves a link found on `base` (absolute, //host, /path, path, ?query). Other schemes give ''. */
function resolveUrl_(base, rel) {
  rel = String(rel || '').trim();
  if (!rel) return '';
  if (/^https?:\/\//i.test(rel)) return rel;
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) return ''; // data:, javascript:, mailto: …
  var m = /^(https?:)\/\/([^\/?#]+)([^?#]*)/i.exec(base);
  if (!m) return '';
  if (rel.indexOf('//') === 0) return m[1] + rel;
  if (rel.charAt(0) === '/') return m[1] + '//' + m[2] + rel;
  if (rel.charAt(0) === '?') return m[1] + '//' + m[2] + (m[3] || '/') + rel;
  var dir = (m[3] || '/').replace(/[^\/]*$/, '');
  var parts = (dir + rel).split('/');
  var out = [];
  parts.forEach(function (p, i) {
    if (p === '..') { if (out.length > 1) out.pop(); }
    else if (p !== '.' || i === parts.length - 1) out.push(p === '.' ? '' : p);
  });
  return m[1] + '//' + m[2] + out.join('/');
}

/* ---------- picture checks ---------- */

/** {mime, width, height} of a JPEG, PNG or WebP by its bytes, or null (GIF, SVG and others are refused). */
function imageInfo_(bytes) {
  var b = function (i) { return bytes[i] & 0xff; };
  if (bytes.length < 32) return null;
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) {
    var size = jpegSize_(bytes);
    return size ? { mime: 'image/jpeg', width: size.width, height: size.height } : null;
  }
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) {
    return { mime: 'image/png', width: (b(16) << 24 | b(17) << 16 | b(18) << 8 | b(19)) >>> 0, height: (b(20) << 24 | b(21) << 16 | b(22) << 8 | b(23)) >>> 0 };
  }
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) {
    var chunk = String.fromCharCode(b(12), b(13), b(14), b(15));
    if (chunk === 'VP8 ') return { mime: 'image/webp', width: (b(26) | b(27) << 8) & 0x3fff, height: (b(28) | b(29) << 8) & 0x3fff };
    if (chunk === 'VP8L') {
      return { mime: 'image/webp', width: 1 + (((b(22) & 0x3f) << 8) | b(21)), height: 1 + (((b(24) & 0x0f) << 10) | (b(23) << 2) | ((b(22) & 0xc0) >> 6)) };
    }
    if (chunk === 'VP8X') return { mime: 'image/webp', width: 1 + (b(24) | b(25) << 8 | b(26) << 16), height: 1 + (b(27) | b(28) << 8 | b(29) << 16) };
  }
  return null;
}

/** Big enough for a photo, not a thin banner or strip. */
function goodPictureShape_(info) {
  var w = info.width;
  var h = info.height;
  if (!w || !h || w > 12000 || h > 12000) return false;
  var lo = Math.min(w, h);
  var hi = Math.max(w, h);
  return lo >= 250 && hi >= 450 && hi / lo <= 3.2;
}

function bytesHex_(bytes) {
  return bytes.map(function (x) { var v = (x < 0 ? x + 256 : x).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

/** Simple per-hour counter in CacheService (approximate under concurrency, which is fine here). */
function limitPerHour_(key, limit) {
  var cache = CacheService.getScriptCache();
  var k = 'rl:' + key + ':' + Math.floor(Date.now() / 3600e3);
  var n = Number(cache.get(k) || 0);
  if (n >= limit) throw apiError_('rate_limited', 'Please wait a little before trying again.');
  cache.put(k, String(n + 1), 3700);
}
