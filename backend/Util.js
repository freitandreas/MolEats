/** MolEats backend – small helpers. */

function ApiError_(code, message, data) {
  this.code = code;
  this.message = message || code;
  this.data = data;
}

/** An error the client may show; code is the stable key the app translates, data optional details. */
function apiError_(code, message, data) {
  return new ApiError_(code, message, data);
}

function nowIso_() {
  return new Date().toISOString();
}

/** ~244 random bits as 64 hex chars (Apps Script has no crypto.getRandomValues; getUuid is v4-random). */
function randomToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

/** HMAC-SHA256 with the secret pepper, base64url. Used to store tokens and codes without being able to read them back. */
function hashSecret_(value) {
  var sig = Utilities.computeHmacSha256Signature(String(value), requireProp_('TOKEN_PEPPER'));
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, '');
}

function slugify_(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'item';
}

/** Readable, URL-safe id: "<slug>-<4 random chars>". */
function newId_(name) {
  var rand = Utilities.getUuid().replace(/-/g, '').slice(0, 4);
  return slugify_(name) + '-' + rand;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function withScriptLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw apiError_('busy', 'Server is busy, please retry.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** Column number (1-based) to A1 letters. */
function colLetter_(n) {
  var s = '';
  while (n > 0) {
    var m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/* ---------- input validation (every value from the client is untrusted) ---------- */

/** Trimmed text without control characters; single-line unless opts.multiline. Throws invalid_input. */
function cleanText_(value, field, opts) {
  opts = opts || {};
  var s = typeof value === 'string' ? value : '';
  s = opts.multiline
    ? s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ').replace(/\n{3,}/g, '\n\n')
    : s.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ');
  s = s.trim();
  var min = opts.min || 0;
  var max = opts.max || 1000;
  if (s.length < min || s.length > max) {
    throw apiError_('invalid_input', field + ' must have ' + min + '–' + max + ' characters.');
  }
  return s;
}

function cleanEmail_(value) {
  var e = String(value || '').trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[a-z]{2,}$/.test(e)) {
    throw apiError_('invalid_email', 'Please enter a valid email address.');
  }
  return e;
}

function cleanLang_(value) {
  return value === 'de' ? 'de' : 'en';
}

function escapeHtml_(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 6-digit code from 48 random bits of a v4 UUID (the first 12 hex digits are random). */
function sixDigitCode_() {
  var n = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16);
  return ('000000' + (n % 1000000)).slice(-6);
}

function isExpired_(iso) {
  var t = Date.parse(iso);
  return !t || t < Date.now();
}
