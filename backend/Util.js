/** MolEats backend – small helpers. */

function ApiError_(code, message) {
  this.code = code;
  this.message = message || code;
}

function apiError_(code, message) {
  return new ApiError_(code, message);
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
