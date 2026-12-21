/**
 * MolEats backend – helpers shared by all member writes (places, ratings, comments, photos).
 *
 * Checks read the cached public snapshot instead of the sheet: inside transact_ (script lock) it is
 * exactly the current state, because every API write patches it and manual edits drop it.
 * New rows get ids derived from a client id, so a retried request finds its own row instead of
 * creating a second one.
 */

var EARTH_M = 6371000;

/** The current data of a scope (default: the public data). Call inside transact_ for a consistent view. */
function snapshotNow_(scope) {
  return loadSnapshot_(getState_(scope), scope);
}

function snapRows_(snap, table) {
  return snap.tables[table] || [];
}

function snapFind_(snap, table, id) {
  return snapRows_(snap, table).filter(function (r) { return r.id === id; })[0] || null;
}

function liveRow_(snap, table, id, what) {
  var row = typeof id === 'string' ? snapFind_(snap, table, id) : null;
  if (!row || row.deleted) throw apiError_('not_found', (what || table) + ' not found.');
  return row;
}

/** 12–32 hex chars from the device (crypto.randomUUID without dashes). */
function cleanClientId_(value) {
  var s = String(value || '').toLowerCase();
  if (!/^[0-9a-f]{12,32}$/.test(s)) throw apiError_('invalid_input', 'Missing request id.');
  return s.slice(0, 16);
}

/** Write answer: the revision and every public row the write changed (the app merges them at once). */
function writeResult_(res, extra) {
  var tables = {};
  Object.keys(res.written || {}).forEach(function (t) {
    if (SCHEMA[t] && SCHEMA[t].sync) tables[t] = res.written[t].map(function (r) { return publicRow_(t, r); });
  });
  var out = { rev: res.rev, epoch: getState_().epoch, tables: tables };
  Object.keys(extra || {}).forEach(function (k) { out[k] = extra[k]; });
  return out;
}

/** Rows this user created in the last `ms` milliseconds (tombstones carry no author and are skipped). */
function recentByUser_(snap, table, userId, ms) {
  var since = Date.now() - ms;
  return snapRows_(snap, table).filter(function (r) {
    return r.createdBy === userId && Date.parse(r.createdAt) > since;
  }).length;
}

function canModerate_(user, row) {
  return user.role === 'admin' || (row.createdBy && row.createdBy === user.id);
}

/** Targets for ratings, comments and photos. Dishes are addressed as "<placeId>.<key>" (see Menus.js). */
var TARGET_TABLES = { place: 'Places', comment: 'Comments', recipe: 'Recipes' };

function liveTarget_(snap, targetType, targetId, allowed) {
  if (allowed.indexOf(targetType) === -1) throw apiError_('invalid_input', 'Unsupported target.');
  if (targetType === 'dish') return liveDish_(snap, targetId);
  return liveRow_(snap, TARGET_TABLES[targetType], targetId, targetType);
}

function distanceM_(a, b) {
  var rad = Math.PI / 180;
  var dLat = (b.lat - a.lat) * rad;
  var dLng = (b.lng - a.lng) * rad;
  var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.pow(Math.sin(dLng / 2), 2);
  return 2 * EARTH_M * Math.asin(Math.sqrt(h));
}

/** Same comparison the app uses for "Already in MolEats". */
function normName_(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function historyRow_(rev, targetType, targetId, field, oldValue, newValue, user, now) {
  return {
    id: 'h' + Utilities.getUuid().replace(/-/g, '').slice(0, 11), rev: rev, targetType: targetType, targetId: targetId,
    field: field, oldValue: oldValue === undefined ? null : oldValue, newValue: newValue === undefined ? null : newValue,
    createdAt: now, createdBy: user.id
  };
}

function intInRange_(value, min, max, field) {
  var n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw apiError_('invalid_input', field + ' must be ' + min + '–' + max + '.');
  return n;
}
