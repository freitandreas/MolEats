/**
 * MolEats backend – installable spreadsheet triggers (created by setup()).
 * Manual edits in the sheet don't go through the API, so these keep devices in sync.
 */

/** A cell range was edited by hand: give the touched rows a new revision (and an id if missing). */
function onSheetEdit(e) {
  if (!e || !e.range || typeof e.range.getSheet !== 'function') return;
  markRun_('onSheetEdit');
  var sheet = e.range.getSheet();
  var table = sheet.getName();
  if (!SCHEMA[table]) return;
  var first = Math.max(2, e.range.getRow());
  var last = e.range.getLastRow();
  if (last < first) return;

  transact_(function (rev) {
    var lastCol = sheet.getLastColumn();
    var header = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    var rows = sheet.getRange(first, 1, last - first + 1, lastCol).getValues();
    var c = {
      id: header.indexOf('id'), rev: header.indexOf('rev'), updatedAt: header.indexOf('updatedAt'),
      name: header.indexOf('name')
    };
    if (c.rev < 0) return null;
    var now = nowIso_();
    var cell = function (r, col) { return quoteTab_(table) + '!' + colLetter_(col + 1) + r; };
    var data = [];
    rows.forEach(function (row, i) {
      var hasContent = row.some(function (v, j) { return j !== c.rev && j !== c.updatedAt && v !== '' && v !== null; });
      if (!hasContent) return;
      var r = first + i;
      if (c.id >= 0 && !row[c.id]) data.push({ range: cell(r, c.id), values: [[newId_(c.name >= 0 ? row[c.name] : table)]] });
      data.push({ range: cell(r, c.rev), values: [[rev]] });
      if (c.updatedAt >= 0) data.push({ range: cell(r, c.updatedAt), values: [[now]] });
    });
    if (data.length) Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: 'RAW', data: data }, sheetId_());
    return null; // rows changed outside the API → rebuild the snapshot
  }, scopeOf_(table));
}

/** Rows, columns or tabs were removed (or similar): devices must reload everything. */
function onSheetChange(e) {
  if (!e || typeof e.changeType !== 'string') return;
  markRun_('onSheetChange');
  if (['EDIT', 'INSERT_ROW', 'INSERT_COLUMN', 'FORMAT'].indexOf(e.changeType) !== -1) return;
  withScriptLock_(function () {
    var props = PropertiesService.getScriptProperties();
    props.setProperties({
      EPOCH: newEpoch_(),
      REV: String((Number(props.getProperty('REV')) || 0) + 1),
      PREV: String((Number(props.getProperty('PREV')) || 0) + 1)
    });
    clearCachedSnapshot_('main');
    clearCachedSnapshot_('prices');
  });
}
