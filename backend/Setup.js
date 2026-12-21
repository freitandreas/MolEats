/**
 * MolEats backend – one-time setup. Run setup() from the Apps Script editor after setting the
 * Script Properties SHEET_ID, ADMIN_EMAIL and APP_URL (Project Settings → Script properties).
 * Safe to run again: it only adds what is missing.
 */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var missing = ['SHEET_ID', 'ADMIN_EMAIL', 'APP_URL'].filter(function (k) { return !props.getProperty(k); });
  if (missing.length) {
    throw new Error('Set these Script Properties first (Project Settings → Script properties): ' + missing.join(', '));
  }
  if (!props.getProperty('TOKEN_PEPPER')) props.setProperty('TOKEN_PEPPER', randomToken_() + randomToken_());
  if (!props.getProperty('REV')) props.setProperty('REV', '0');
  if (!props.getProperty('EPOCH')) props.setProperty('EPOCH', newEpoch_());

  ensureTabs_();
  ensurePhotoFolder_();
  ensureAdminUser_();
  var seeded = importSeedPlaces_();
  backfillCountry_();
  installTriggers_();
  clearCachedSnapshot_();
  clearUsersCache_();
  console.log('Setup done. Seed places added: ' + seeded + '. Revision: ' + getState_().rev);
}

function ensureTabs_() {
  var ss = SpreadsheetApp.openById(sheetId_());
  Object.keys(SCHEMA).forEach(function (table) {
    var sh = ss.getSheetByName(table) || ss.insertSheet(table);
    var lastCol = sh.getLastColumn();
    var header = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    var missingCols = SCHEMA[table].cols.filter(function (c) { return header.indexOf(c) === -1; });
    if (missingCols.length) {
      var needed = header.length + missingCols.length - sh.getMaxColumns();
      if (needed > 0) sh.insertColumnsAfter(sh.getMaxColumns(), needed);
      sh.getRange(1, header.length + 1, 1, missingCols.length).setValues([missingCols]);
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold');
  });
  // Remove the spreadsheet's default empty tab.
  ss.getSheets().forEach(function (sh) {
    if (!SCHEMA[sh.getName()] && sh.getLastRow() === 0 && sh.getLastColumn() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sh);
    }
  });
}

function ensureAdminUser_() {
  var email = requireProp_('ADMIN_EMAIL').trim().toLowerCase();
  var tab = readTab_('Users');
  var exists = tab.rows.some(function (r) {
    return String(rowToObject_('Users', tab.header, r).email || '').toLowerCase() === email;
  });
  if (exists) return;
  var now = nowIso_();
  transact_(function (rev) {
    var row = {
      id: newId_('admin'), rev: rev, email: email, name: 'Admin', role: 'admin', status: 'active',
      approvedAt: now, createdAt: now, updatedAt: now, deleted: false
    };
    appendRows_('Users', [row]);
    return { Users: [row] };
  });
}

/** Adds the starting restaurants from SeedData.js that are not in the sheet yet. */
function importSeedPlaces_() {
  var tab = readTab_('Places');
  var idCol = tab.header.indexOf('id');
  var existing = {};
  tab.rows.forEach(function (r) { existing[String(r[idCol])] = true; });
  var todo = SEED_PLACES.filter(function (p) { return !existing[p.id]; });
  if (!todo.length) return 0;
  var now = nowIso_();
  transact_(function (rev) {
    var rows = todo.map(function (p) {
      var row = {
        id: p.id, rev: rev, name: p.name, cuisines: p.cuisines, cuisineDetail: p.cuisineDetail,
        address: p.address, postcode: p.postcode, city: 'Wien', country: 'AT', lat: p.lat, lng: p.lng, osmId: p.osmId,
        tags: p.tags, priceLevel: p.priceLevel, priceSource: 'estimate', priceUpdatedAt: now,
        dietEstimate: { vegan: p.vegan }, createdAt: now, createdBy: '', updatedAt: now, updatedBy: '', deleted: false
      };
      if (p.note && Object.keys(p.note).length) row.note = p.note;
      return row;
    });
    appendRows_('Places', rows);
    return { Places: rows };
  });
  return todo.length;
}

function installTriggers_() {
  var handlers = ['onSheetEdit', 'onSheetChange', 'cleanupAuthTokens', 'mailNotifications'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (handlers.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  var ss = SpreadsheetApp.openById(sheetId_());
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('onSheetChange').forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger('cleanupAuthTokens').timeBased().everyDays(1).atHour(4).create();
  ScriptApp.newTrigger('mailNotifications').timeBased().everyHours(1).create();
}

/** Places from before restaurants outside Vienna were possible: the starting list is all in Vienna (AT). */
function backfillCountry_() {
  var tab = readTab_('Places');
  var todo = tab.rows
    .map(function (r) { return rowToObject_('Places', tab.header, r); })
    .filter(function (p) { return p.id && !p.country && String(p.city) === 'Wien'; });
  if (!todo.length) return;
  transact_(function (rev) {
    var rows = updateRows_('Places', todo.map(function (p) { return { id: p.id, rev: rev, country: 'AT' }; }));
    return { Places: rows };
  });
}
