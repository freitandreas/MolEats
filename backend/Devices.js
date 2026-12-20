/**
 * MolEats backend – a member's devices and the end-to-end encrypted sync between them.
 *
 * A device is a session (AuthTokens row of type "session"). It can be named, and it registers the public
 * half of an ECDH P-256 key pair; the private half never leaves the browser. Week plan, shopping list and
 * pantry exist only on the devices. To sync them, a device encrypts its state for each of the member's
 * other devices (ECDH → HKDF → AES-GCM, in the browser) and passes the ciphertext to relay.sync, so the
 * server never sees the content. It keeps the newest message per (to, from) pair:
 *  - in CacheService (memory only, at most RELAY_CACHE_S), always;
 *  - in the private DeviceInbox tab until the receiving device fetches it (at most RELAY_KEEP_D days),
 *    only when the sender asks for it – the member decides that in the app.
 */

var DEVICE_ID_RE = /^s[0-9a-f]{15}$/;
var DEVICE_KEY_RE = /^[A-Za-z0-9_-]{87}$/; // raw P-256 public key (65 bytes), base64url without padding
var RELAY_DATA_RE = /^[A-Za-z0-9_.-]+$/;   // "1.<flags>.<iv>.<ciphertext>", base64url parts
var DEVICES_CACHE_S = 3600;
var SEEN_CACHE_S = 21600;
var ONLINE_MS = 5 * 60 * 1000;

/* ---------- presence and the device list ---------- */

/** Notes that a session was used just now ("active now" in the device list). Never fails a request. */
function markSeen_(sessionId) {
  try {
    CacheService.getScriptCache().put('seen:' + sessionId, String(Date.now()), SEEN_CACHE_S);
  } catch (e) { /* presence is a nicety */ }
}

/** The member's live sessions → [{id, name, key, createdAt, exp}] (cached; cleared when sessions change). */
function devicesOf_(userId, fresh) {
  var cache = CacheService.getScriptCache();
  var key = 'devs:' + userId;
  if (!fresh) {
    var hit = cache.get(key);
    if (hit) {
      try { return JSON.parse(hit); } catch (e) { /* rebuild */ }
    }
  }
  var now = Date.now();
  var list = readAuthTokens_().filter(function (t) {
    return t.type === 'session' && t.userId === userId && !t.usedAt && Date.parse(t.expiresAt) > now;
  }).map(function (t) {
    return { id: t.id, name: String(t.deviceName || ''), key: String(t.deviceKey || ''), createdAt: String(t.createdAt || ''), exp: String(t.expiresAt) };
  });
  try { cache.put(key, JSON.stringify(list), DEVICES_CACHE_S); } catch (e) { /* skip cache */ }
  return list;
}

function clearDevicesCache_(userId) {
  CacheService.getScriptCache().remove('devs:' + userId);
}

/** The signed-in member and the id of this device's session. */
function requireDevice_(ctx) {
  var user = requireUser_(ctx);
  return { user: user, sid: findSession_(ctx.token).id };
}

function cleanDeviceId_(v) {
  if (typeof v !== 'string' || !DEVICE_ID_RE.test(v)) throw apiError_('invalid_input', 'Device: invalid.');
  return v;
}

/** What the member sees about their devices. lastSeen: the last request (or, older than 6 h, the day of it). */
function deviceViews_(userId, sid, list) {
  list = list || devicesOf_(userId);
  var seen = list.length ? CacheService.getScriptCache().getAll(list.map(function (d) { return 'seen:' + d.id; })) : {};
  var now = Date.now();
  return list.map(function (d) {
    var at = Number(seen['seen:' + d.id]) || 0;
    var used = Math.max(at, (Date.parse(d.exp) || 0) - SESSION_TTL_D * DAY_MS, Date.parse(d.createdAt) || 0);
    var v = { id: d.id, name: d.name, createdAt: d.createdAt, lastSeen: new Date(used).toISOString(), online: now - at < ONLINE_MS };
    if (d.key) v.key = d.key;
    if (d.id === sid) v.current = true;
    return v;
  });
}

/* ---------- actions ---------- */

function actionDeviceList_(args, ctx) {
  var d = requireDevice_(ctx);
  return { devices: deviceViews_(d.user.id, d.sid) };
}

/** {id?, name?, key?}: names one of the member's devices (default: this one). Only this device can set its key. */
function actionDeviceUpdate_(args, ctx) {
  var d = requireDevice_(ctx);
  var id = args.id === undefined ? d.sid : cleanDeviceId_(args.id);
  var patch = { id: id };
  if (args.name !== undefined) patch.deviceName = cleanText_(args.name, 'Device name', { max: 40 });
  if (args.key !== undefined) {
    if (id !== d.sid) throw apiError_('forbidden', 'A device can only set its own key.');
    if (args.key !== null && (typeof args.key !== 'string' || !DEVICE_KEY_RE.test(args.key))) throw apiError_('invalid_input', 'Key: invalid.');
    patch.deviceKey = args.key || '';
  }
  if (Object.keys(patch).length === 1) throw apiError_('invalid_input', 'Nothing to change.');
  withScriptLock_(function () {
    if (!devicesOf_(d.user.id, true).some(function (x) { return x.id === id; })) throw apiError_('not_found', 'Device not found.');
    updateRows_('AuthTokens', [patch]);
  });
  clearDevicesCache_(d.user.id);
  return { devices: deviceViews_(d.user.id, d.sid) };
}

/** {id}: signs out another of the member's devices (e.g. a lost phone). */
function actionDeviceSignOut_(args, ctx) {
  var d = requireDevice_(ctx);
  var id = cleanDeviceId_(args.id);
  if (!revokeSessions_(d.user.id, id)) throw apiError_('not_found', 'Device not found.');
  var left = devicesOf_(d.user.id, true);
  var cache = CacheService.getScriptCache();
  cache.removeAll(left.map(function (x) { return 'relay:' + id + ':' + x.id; }).concat(['seen:' + id]));
  return { devices: deviceViews_(d.user.id, d.sid, left) };
}

/**
 * {send?: [{to, data, keep?}], since?: {deviceId: at}} →
 *   {messages: [{from, data, at}], sent: [{to, status}], devices}
 * Hands this device's encrypted messages on and returns those addressed to it that are newer than
 * `since` (per sending device). status: cached | kept | too_large (cached only) | unknown (no such device).
 */
function actionRelaySync_(args, ctx) {
  var d = requireDevice_(ctx);
  var devices = devicesOf_(d.user.id);
  var other = {};
  devices.forEach(function (x) { if (x.id !== d.sid) other[x.id] = true; });

  var send = args.send === undefined ? [] : args.send;
  if (!Array.isArray(send) || send.length > RELAY_MAX_MESSAGES) throw apiError_('invalid_input', 'Messages: invalid.');
  var now = Date.now();
  var cache = CacheService.getScriptCache();
  var entries = {};
  var keep = [];
  var sent = send.map(function (m) {
    if (!m || typeof m !== 'object' || typeof m.to !== 'string' || typeof m.data !== 'string' ||
      m.data.length > RELAY_MAX_CHARS || !RELAY_DATA_RE.test(m.data)) {
      throw apiError_('invalid_input', 'Message: invalid.');
    }
    if (!DEVICE_ID_RE.test(m.to) || !other[m.to]) return { to: m.to.slice(0, 16), status: 'unknown' };
    entries['relay:' + m.to + ':' + d.sid] = JSON.stringify({ data: m.data, at: now });
    if (m.keep !== true) return { to: m.to, status: 'cached' };
    if (m.data.length > RELAY_KEEP_MAX_CHARS) return { to: m.to, status: 'too_large' };
    keep.push(m);
    return { to: m.to, status: 'kept' };
  });
  if (Object.keys(entries).length) cache.putAll(entries, RELAY_CACHE_S);
  if (keep.length) keepMessages_(d, keep, now);

  var since = args.since && typeof args.since === 'object' && !Array.isArray(args.since) ? args.since : {};
  var newest = {};
  var offer = function (m) {
    var after = Number(since[m.from]);
    if (isFinite(after) && m.at <= after) return;
    if (!newest[m.from] || newest[m.from].at < m.at) newest[m.from] = m;
  };
  var froms = Object.keys(other);
  var hits = froms.length ? cache.getAll(froms.map(function (f) { return 'relay:' + d.sid + ':' + f; })) : {};
  froms.forEach(function (from) {
    var raw = hits['relay:' + d.sid + ':' + from];
    if (!raw) return;
    try {
      var m = JSON.parse(raw);
      offer({ from: from, data: String(m.data), at: Number(m.at) || 0 });
    } catch (e) { /* skip */ }
  });
  takeKept_(d, other).forEach(offer);

  return {
    messages: Object.keys(newest).map(function (f) { return newest[f]; }),
    sent: sent,
    devices: deviceViews_(d.user.id, d.sid, devices)
  };
}

/* ---------- the opt-in inbox in the sheet ---------- */

/** Stores messages for devices that are offline: one DeviceInbox row per (to, from), the newest replaces the last. */
function keepMessages_(d, list, now) {
  withScriptLock_(function () {
    withTab_('DeviceInbox', function () {
      var tab = readTab_('DeviceInbox');
      var idCol = tab.header.indexOf('id');
      var have = {};
      tab.rows.forEach(function (r) { if (r[idCol]) have[String(r[idCol])] = true; });
      var expires = new Date(now + RELAY_KEEP_D * DAY_MS).toISOString();
      var rows = list.map(function (m) {
        return { id: m.to + ':' + d.sid, userId: d.user.id, toDevice: m.to, fromDevice: d.sid, data: m.data, at: now, expiresAt: expires };
      });
      var update = rows.filter(function (r) { return have[r.id]; });
      var add = rows.filter(function (r) { return !have[r.id]; });
      if (update.length) updateRows_('DeviceInbox', update);
      if (add.length) appendRows_('DeviceInbox', add);
    });
    var props = PropertiesService.getScriptProperties();
    list.forEach(function (m) { props.setProperty('inbox.' + m.to, '1'); });
  });
}

/** Messages kept in the sheet for this device. They are removed now: the device has them. */
function takeKept_(d, other) {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('inbox.' + d.sid)) return []; // fast path: one property read, no sheet access
  return withScriptLock_(function () {
    return withTab_('DeviceInbox', function () {
      var tab = readTab_('DeviceInbox');
      var now = Date.now();
      var mine = tab.rows.map(function (r) { return rowToObject_('DeviceInbox', tab.header, r); }).filter(function (m) {
        return m.id && m.toDevice === d.sid;
      });
      clearRows_('DeviceInbox', mine.map(function (m) { return String(m.id); }), tab);
      props.deleteProperty('inbox.' + d.sid);
      return mine.filter(function (m) {
        return m.userId === d.user.id && other[m.fromDevice] && Date.parse(m.expiresAt) > now && m.data;
      }).map(function (m) {
        return { from: String(m.fromDevice), data: String(m.data), at: Number(m.at) || 0 };
      });
    });
  });
}

/** Daily: drops fetched, expired and orphaned (device signed out) messages, and stale inbox flags. */
function cleanupDeviceInbox_() {
  withScriptLock_(function () {
    withTab_('DeviceInbox', function () {
      var now = Date.now();
      var live = {};
      readAuthTokens_().forEach(function (t) {
        if (t.type === 'session' && !t.usedAt && Date.parse(t.expiresAt) > now) live[t.id] = true;
      });
      var left = {};
      var removed = compactTab_('DeviceInbox', function (m) {
        var keep = !!live[m.toDevice] && Date.parse(m.expiresAt) > now;
        if (keep) left[m.toDevice] = true;
        return keep;
      });
      var props = PropertiesService.getScriptProperties();
      Object.keys(props.getProperties()).forEach(function (k) {
        if (k.indexOf('inbox.') === 0 && !left[k.slice(6)]) props.deleteProperty(k);
      });
      if (removed) console.log('DeviceInbox cleanup: removed ' + removed);
    });
  });
}
