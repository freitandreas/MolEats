/**
 * MolEats backend – sheet access and the cached public snapshot.
 *
 * All writes go through the Sheets API with valueInputOption RAW: user text such as
 * "=IMPORTXML(...)" is stored as text and never evaluated as a formula in the admin's sheet.
 */

var SNAP_CHUNK_CHARS = 32000; // CacheService allows 100 KB per value; 32k chars stay below even with 3-byte UTF-8

function sheetId_() {
  return requireProp_('SHEET_ID');
}

function quoteTab_(table) {
  return "'" + table + "'";
}

/**
 * Reads whole tabs with one Sheets API call → {Table: {header, rows}}. A tab that doesn't exist yet (a
 * table added by an update) is created first: the Sheets API fails the whole read for a missing range.
 */
function readTabs_(tables) {
  var res = withTabs_(tables, function () {
    return Sheets.Spreadsheets.Values.batchGet(sheetId_(), {
      ranges: tables.map(quoteTab_),
      valueRenderOption: 'UNFORMATTED_VALUE',
      dateTimeRenderOption: 'FORMATTED_STRING'
    });
  });
  var out = {};
  (res.valueRanges || []).forEach(function (vr, i) {
    var values = vr.values || [];
    out[tables[i]] = { header: (values[0] || []).map(String), rows: values.slice(1) };
  });
  return out;
}

function readTab_(table) {
  return readTabs_([table])[table];
}

/** Sheet row → object. Empty cells are omitted, JSON columns parsed (text typed by hand is kept as text). */
function rowToObject_(table, header, row) {
  var json = SCHEMA[table].json;
  var obj = {};
  for (var i = 0; i < header.length; i++) {
    var key = header[i];
    if (!key) continue;
    var v = row[i];
    if (v === '' || v === null || v === undefined) continue;
    if (key === 'deleted') {
      if (v === true || String(v).toUpperCase() === 'TRUE') obj.deleted = true;
      continue;
    }
    if (json.indexOf(key) !== -1 && typeof v === 'string') {
      try { v = JSON.parse(v); } catch (e) { /* keep text */ }
    }
    obj[key] = v;
  }
  return obj;
}

function objectToRow_(table, header, obj) {
  var json = SCHEMA[table].json;
  return header.map(function (key) {
    if (!key || !Object.prototype.hasOwnProperty.call(obj, key)) return '';
    var v = obj[key];
    if (v === null || v === undefined || v === '') return '';
    if (json.indexOf(key) !== -1 || typeof v === 'object') return JSON.stringify(v);
    return v;
  });
}

/** What leaves the server: deleted rows shrink to a tombstone, private columns are dropped. */
function publicRow_(table, obj) {
  if (obj.deleted || (table === 'Users' && isUserHidden_(obj))) return { id: obj.id, rev: obj.rev, deleted: true };
  var cols = SCHEMA[table].publicCols;
  var out = {};
  Object.keys(obj).forEach(function (c) {
    var v = obj[c];
    // Same shape as a row read back from the sheet: no empty values, no "deleted: false".
    if (v === undefined || v === null || v === '' || c === 'deleted') return;
    if (cols && cols.indexOf(c) === -1) return;
    out[c] = v;
  });
  return out;
}

/** Header row only (one small read). Missing schema columns are added on the fly (e.g. after an update). */
function headerFor_(table, keys) {
  var res = withTabs_([table], function () {
    return Sheets.Spreadsheets.Values.get(sheetId_(), quoteTab_(table) + '!1:1');
  });
  var header = ((res.values || [])[0] || []).map(String);
  if (missingCols_(table, header, keys).length) {
    ensureTabs_();
    header = ((Sheets.Spreadsheets.Values.get(sheetId_(), quoteTab_(table) + '!1:1').values || [])[0] || []).map(String);
  }
  return header;
}

function missingCols_(table, header, keys) {
  return keys.filter(function (k) { return SCHEMA[table].cols.indexOf(k) !== -1 && header.indexOf(k) === -1; });
}

function keysOf_(objs) {
  var seen = {};
  objs.forEach(function (o) { Object.keys(o).forEach(function (k) { seen[k] = true; }); });
  return Object.keys(seen);
}

function appendRows_(table, objs) {
  if (!objs.length) return;
  var header = headerFor_(table, keysOf_(objs));
  Sheets.Spreadsheets.Values.append(
    { values: objs.map(function (o) { return objectToRow_(table, header, o); }) },
    sheetId_(), quoteTab_(table) + '!A1',
    { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' }
  );
}

/** Merges patches ({id, ...fields}) into existing rows. Returns the merged objects. */
function updateRows_(table, patches) {
  if (!patches.length) return [];
  var tab = readTab_(table);
  if (missingCols_(table, tab.header, keysOf_(patches)).length) {
    ensureTabs_();
    tab = readTab_(table);
  }
  var idCol = tab.header.indexOf('id');
  var rowOf = {};
  tab.rows.forEach(function (r, i) { if (r[idCol]) rowOf[String(r[idCol])] = i; });
  var data = [];
  var merged = patches.map(function (p) {
    var i = rowOf[p.id];
    if (i === undefined) throw apiError_('not_found', table + ' ' + p.id + ' not found.');
    var obj = rowToObject_(table, tab.header, tab.rows[i]);
    Object.keys(p).forEach(function (k) {
      if (p[k] === '' || p[k] === null || p[k] === undefined) delete obj[k]; // cleared cell
      else obj[k] = p[k];
    });
    data.push({ range: quoteTab_(table) + '!A' + (i + 2), values: [objectToRow_(table, tab.header, obj)] });
    return obj;
  });
  Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: 'RAW', data: data }, sheetId_());
  return merged;
}

/** Blank rows of the width of the header (for rewriting a range in place). */
function blankRows_(n, width) {
  var out = [];
  for (var i = 0; i < n; i++) {
    var r = [];
    for (var j = 0; j < width; j++) r.push('');
    out.push(r);
  }
  return out;
}

/** Empties the rows with these ids (private tabs; compactTab_ removes the gaps later). Call under the script lock. */
function clearRows_(table, ids, tab) {
  if (!ids.length) return 0;
  tab = tab || readTab_(table);
  var idCol = tab.header.indexOf('id');
  var data = [];
  tab.rows.forEach(function (r, i) {
    if (ids.indexOf(String(r[idCol])) !== -1) data.push({ range: quoteTab_(table) + '!A' + (i + 2), values: blankRows_(1, tab.header.length) });
  });
  if (data.length) Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: 'RAW', data: data }, sheetId_());
  return data.length;
}

/**
 * Rewrites a private tab with only the rows keep(row) accepts (and no empty ones). Values only, no row
 * deletes, so the tab's layout stays as it is. Returns the number of rows removed. Call under the script lock.
 */
function compactTab_(table, keep) {
  var tab = readTab_(table);
  var width = tab.header.length;
  var kept = tab.rows.filter(function (r) {
    var o = rowToObject_(table, tab.header, r);
    return !!o.id && keep(o);
  });
  var removed = tab.rows.length - kept.length;
  if (!removed) return 0;
  var values = kept.map(function (r) {
    var out = r.slice(0, width);
    while (out.length < width) out.push('');
    return out;
  }).concat(blankRows_(removed, width));
  Sheets.Spreadsheets.Values.update({ values: values }, sheetId_(), quoteTab_(table) + '!A2', { valueInputOption: 'RAW' });
  return removed;
}

/**
 * Runs fn(); if it failed because one of the tabs doesn't exist yet (a tab added by an update while
 * setup() was not run again), creates the missing tabs and runs fn() once more.
 */
function withTabs_(tables, fn) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ApiError_) throw e;
    var ss = SpreadsheetApp.openById(sheetId_());
    if (tables.every(function (t) { return ss.getSheetByName(t); })) throw e;
    try {
      ensureTabs_();
    } catch (e2) {
      console.warn('Creating tabs: ' + e2); // another request may be creating the same tab right now
    }
    return fn();
  }
}

function withTab_(table, fn) {
  return withTabs_([table], fn);
}

/* ---------- revisions ---------- */

/**
 * Data scopes, each with its own revision counter and cached snapshot:
 *  - main: the public sync every device loads (snapshot holds public rows only)
 *  - prices: the group's grocery prices, members only, loaded when the price pages open. Its snapshot
 *    keeps whole rows (the author is needed for limits and deleting one's own receipt); private columns
 *    are dropped when rows are sent (publicRow_).
 * EPOCH is shared: rows removed by hand reset both.
 */
var SCOPES_ = {
  main: { revKey: 'REV', cache: 'snap', full: false },
  prices: { revKey: 'PREV', cache: 'psnap', full: true }
};

function scopeOf_(table) {
  return (SCHEMA[table] && SCHEMA[table].scope) || 'main';
}

function scopeTables_(scope) {
  return Object.keys(SCHEMA).filter(function (t) { return SCHEMA[t].sync && scopeOf_(t) === scope; });
}

function getState_(scope) {
  var p = PropertiesService.getScriptProperties();
  return { rev: Number(p.getProperty(SCOPES_[scope || 'main'].revKey)) || 0, epoch: p.getProperty('EPOCH') || '' };
}

function newEpoch_() {
  return Utilities.getUuid().slice(0, 8);
}

/** Returned by a transact_ function that turned out to have nothing to write (no new revision). */
var NO_WRITE_ = { noWrite: true };

/**
 * Runs fn(rev) under the script lock with the scope's next revision number (default scope: main).
 * fn writes rows (all stamped with rev) and returns {Table: [full row objects]} to patch the
 * cached snapshot, null to drop the cache, or NO_WRITE_. The revision is committed only after the
 * rows are written, so a reader that reads it before the data never misses a row.
 */
function transact_(fn, scope) {
  scope = scope || 'main';
  var revKey = SCOPES_[scope].revKey;
  return withScriptLock_(function () {
    var props = PropertiesService.getScriptProperties();
    var prevRev = Number(props.getProperty(revKey)) || 0;
    var rev = prevRev + 1;
    var written = fn(rev);
    if (written === NO_WRITE_) return { rev: prevRev, written: {}, noWrite: true };
    props.setProperty(revKey, String(rev));
    if (written) patchSnapshot_(prevRev, rev, written, scope);
    else clearCachedSnapshot_(scope);
    if (scope === 'main' && (!written || written.Users)) clearUsersCache_();
    return { rev: rev, written: written };
  });
}

/* ---------- snapshots (the sync tables of a scope, cached in CacheService) ---------- */

function loadSnapshot_(state, scope) {
  scope = scope || 'main';
  var cached = readCachedSnapshot_(scope);
  if (cached && cached.rev === state.rev && cached.epoch === state.epoch) return cached;
  var snap = buildSnapshot_(state, scope);
  writeCachedSnapshot_(snap, scope);
  return snap;
}

/** A row as the scope's snapshot keeps it: public columns only, or the whole row (prices). */
function snapRow_(table, obj, scope) {
  return SCOPES_[scope].full ? obj : publicRow_(table, obj);
}

/** state must be read before the data (see transact_). */
function buildSnapshot_(state, scope) {
  scope = scope || 'main';
  var tables = scopeTables_(scope);
  var tabs = readTabs_(tables);
  var out = {};
  tables.forEach(function (t) {
    var tab = tabs[t];
    var rows = [];
    if (tab) {
      tab.rows.forEach(function (r) {
        var obj = rowToObject_(t, tab.header, r);
        if (obj.id) rows.push(snapRow_(t, obj, scope));
      });
    }
    out[t] = rows;
  });
  return { rev: state.rev, epoch: state.epoch, tables: out };
}

function patchSnapshot_(prevRev, rev, written, scope) {
  scope = scope || 'main';
  var snap = readCachedSnapshot_(scope);
  if (!snap || snap.rev !== prevRev) {
    clearCachedSnapshot_(scope);
    return;
  }
  Object.keys(written).forEach(function (t) {
    if (!SCHEMA[t] || !SCHEMA[t].sync || scopeOf_(t) !== scope) return;
    var list = snap.tables[t] || (snap.tables[t] = []);
    var index = {};
    list.forEach(function (r, i) { index[r.id] = i; });
    written[t].forEach(function (row) {
      var kept = snapRow_(t, row, scope);
      if (index[kept.id] !== undefined) list[index[kept.id]] = kept;
      else list.push(kept);
    });
  });
  snap.rev = rev;
  writeCachedSnapshot_(snap, scope);
}

function writeCachedSnapshot_(snap, scope) {
  var prefix = SCOPES_[scope || 'main'].cache;
  var json = JSON.stringify(snap);
  var gen = Utilities.getUuid().slice(0, 8);
  var n = Math.ceil(json.length / SNAP_CHUNK_CHARS) || 1;
  var entries = {};
  for (var i = 0; i < n; i++) entries[prefix + ':' + gen + ':' + i] = json.substr(i * SNAP_CHUNK_CHARS, SNAP_CHUNK_CHARS);
  try {
    var cache = CacheService.getScriptCache();
    cache.putAll(entries, CACHE_TTL_S);
    cache.put(prefix + ':meta', JSON.stringify({ gen: gen, n: n }), CACHE_TTL_S); // meta last: readers never see half a snapshot
  } catch (e) {
    console.warn('Snapshot cache write failed: ' + e.message);
  }
}

function readCachedSnapshot_(scope) {
  var prefix = SCOPES_[scope || 'main'].cache;
  var cache = CacheService.getScriptCache();
  var meta = cache.get(prefix + ':meta');
  if (!meta) return null;
  try {
    meta = JSON.parse(meta);
    var keys = [];
    for (var i = 0; i < meta.n; i++) keys.push(prefix + ':' + meta.gen + ':' + i);
    var parts = cache.getAll(keys);
    var json = '';
    for (var j = 0; j < keys.length; j++) {
      if (parts[keys[j]] == null) return null;
      json += parts[keys[j]];
    }
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

function clearCachedSnapshot_(scope) {
  CacheService.getScriptCache().remove(SCOPES_[scope || 'main'].cache + ':meta');
}
