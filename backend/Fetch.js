/**
 * MolEats backend – the preview picture of a restaurant's website.
 *
 * Sites name one picture for link previews (og:image / twitter:image). The app offers it as a
 * suggestion; the member decides whether to add it, and the photo keeps a link to its source.
 * Nothing else from the page is used. Members only and rate-limited, so the endpoint can't be used
 * as an open fetch proxy. Only pictures (checked by their first bytes) are returned, never HTML.
 */

var PREVIEW_MAX_HTML_CHARS = 600000;
var PREVIEW_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
var PREVIEW_PER_USER_PER_HOUR = 30;
var PREVIEW_MAX_REDIRECTS = 5;

/** {url} → {found: false, reason} | {found: true, image (base64), mime, source (page URL)} */
function actionPlacePreviewImage_(args, ctx) {
  var user = requireUser_(ctx);
  var pageUrl = cleanWebUrl_(args.url);
  if (!pageUrl) throw apiError_('invalid_input', 'Website must start with https://');
  limitPerHour_('preview:' + user.id, PREVIEW_PER_USER_PER_HOUR);

  var page = fetchFollowing_(pageUrl, 'text/html,application/xhtml+xml');
  if (!page || page.code !== 200) return { found: false, reason: 'unreachable' };
  if (headerValue_(page.headers, 'content-type').toLowerCase().indexOf('html') === -1) return { found: false, reason: 'none' };
  var html = page.response.getContentText().slice(0, PREVIEW_MAX_HTML_CHARS);
  var imageUrl = previewImageUrl_(html, page.url);
  if (!imageUrl) return { found: false, reason: 'none' };

  var img = fetchFollowing_(imageUrl, 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8');
  if (!img || img.code !== 200) return { found: false, reason: 'unreachable' };
  var bytes = img.response.getContent();
  if (bytes.length < 2000 || bytes.length > PREVIEW_MAX_IMAGE_BYTES) return { found: false, reason: 'none' };
  var mime = imageKind_(bytes);
  if (!mime) return { found: false, reason: 'none' };
  return { found: true, image: Utilities.base64Encode(bytes), mime: mime, source: page.url };
}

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

/** Follows redirects itself so every hop is checked and the final URL is known. */
function fetchFollowing_(url, accept) {
  for (var hop = 0; hop <= PREVIEW_MAX_REDIRECTS; hop++) {
    var res;
    try {
      res = UrlFetchApp.fetch(url, {
        followRedirects: false,
        muteHttpExceptions: true,
        validateHttpsCertificates: true,
        headers: { Accept: accept, 'Accept-Language': 'de,en;q=0.8' }
      });
    } catch (e) {
      return null; // DNS, TLS, timeout
    }
    var code = res.getResponseCode();
    var headers = res.getAllHeaders();
    if (code >= 300 && code < 400) {
      var next = cleanWebUrl_(resolveUrl_(url, headerValue_(headers, 'location')));
      if (!next) return null;
      url = next;
      continue;
    }
    return { code: code, url: url, headers: headers, response: res };
  }
  return null;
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

/** The picture a page names for link previews, as an absolute URL, or ''. */
function previewImageUrl_(html, baseUrl) {
  var wanted = ['og:image:secure_url', 'og:image:url', 'og:image', 'twitter:image', 'twitter:image:src'];
  var found = {};
  var metas = html.match(/<meta\b[^>]*>/gi) || [];
  metas.forEach(function (tag) {
    var key = (attr_(tag, 'property') || attr_(tag, 'name')).toLowerCase();
    var content = attr_(tag, 'content');
    if (wanted.indexOf(key) !== -1 && content && !found[key]) found[key] = content;
  });
  var links = html.match(/<link\b[^>]*>/gi) || [];
  links.forEach(function (tag) {
    if (attr_(tag, 'rel').toLowerCase() === 'image_src' && attr_(tag, 'href') && !found.image_src) found.image_src = attr_(tag, 'href');
  });
  var order = wanted.concat(['image_src']);
  for (var i = 0; i < order.length; i++) {
    var raw = found[order[i]];
    if (!raw || /^data:/i.test(raw) || /\.svg(\?|#|$)/i.test(raw)) continue;
    var abs = cleanWebUrl_(resolveUrl_(baseUrl, decodeEntities_(raw)));
    if (abs) return abs;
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

/** Resolves a link found on `base` (absolute, //host, /path, path, ?query). */
function resolveUrl_(base, rel) {
  rel = String(rel || '').trim();
  if (!rel) return '';
  if (/^https?:\/\//i.test(rel)) return rel;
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

/** Picture type from its first bytes (JPEG, PNG, GIF, WebP), or ''. SVG is never accepted. */
function imageKind_(bytes) {
  var b = function (i) { return bytes[i] & 0xff; };
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return 'image/gif';
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'image/webp';
  return '';
}

/** Simple per-hour counter in CacheService (approximate under concurrency, which is fine here). */
function limitPerHour_(key, limit) {
  var cache = CacheService.getScriptCache();
  var k = 'rl:' + key + ':' + Math.floor(Date.now() / 3600e3);
  var n = Number(cache.get(k) || 0);
  if (n >= limit) throw apiError_('rate_limited', 'Please wait a little before trying again.');
  cache.put(k, String(n + 1), 3700);
}
