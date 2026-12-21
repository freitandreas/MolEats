/**
 * MolEats backend – error log and status for the admin.
 *
 * Server errors (from doPost) and errors the app reports ('log.client') go into a short log in the
 * Script Properties, not the sheet: nothing slow on the error path, and it still works when the sheet
 * is the problem. The same error is counted instead of repeated. No personal data: no user ids, and
 * email addresses and long tokens or ids in messages are masked.
 *
 * The admin sees the log and a health check in the app ('admin.status') and gets new errors in a
 * daily email.
 */

var ERRLOG_KEY = 'ERRLOG';
var ERRLOG_MAX = 40;
var ERRLOG_CHARS = 8500; // a property value holds at most 9 kB
var CLIENT_LOG_PER_10_MIN = 20; // reports from all devices together

/** The daily and time-based jobs setup() installs (and which must exist). */
var EXPECTED_TRIGGERS = ['onSheetEdit', 'onSheetChange', 'cleanupAuthTokens', 'mailNotifications'];

function maskText_(value, max) {
  return String(value || '')
    .replace(/[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+/g, '<email>')
    .replace(/[A-Za-z0-9_-]{24,}/g, '<id>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function readErrorLog_() {
  try {
    var list = JSON.parse(PropertiesService.getScriptProperties().getProperty(ERRLOG_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

/** Adds an error to the log (or counts it again). Never throws. */
function logError_(kind, where, message, detail) {
  try {
    var lock = LockService.getScriptLock();
    var locked = lock.tryLock(1000); // a lost count is better than a second timeout
    try {
      var entry = { k: kind, a: maskText_(where, 60), m: maskText_(message, 200), d: maskText_(detail, 160) };
      var now = nowIso_();
      var list = readErrorLog_();
      var same = list.filter(function (e) { return e.k === entry.k && e.a === entry.a && e.m === entry.m; })[0];
      if (same) {
        same.n = (Number(same.n) || 1) + 1;
        same.l = now;
        if (entry.d) same.d = entry.d;
      } else {
        entry.n = 1;
        entry.f = now;
        entry.l = now;
        list.push(entry);
      }
      list.sort(function (a, b) { return String(b.l).localeCompare(String(a.l)); });
      list = list.slice(0, ERRLOG_MAX);
      while (list.length > 1 && JSON.stringify(list).length > ERRLOG_CHARS) list.pop();
      PropertiesService.getScriptProperties().setProperty(ERRLOG_KEY, JSON.stringify(list));
    } finally {
      if (locked) lock.releaseLock();
    }
  } catch (e) {
    console.error('Error log failed: ' + e);
  }
}

/** Where in the code: the first stack line that points into a script file ("Prices:120"). */
function errorWhere_(err) {
  var stack = String((err && err.stack) || '');
  var m = stack.match(/\(?([A-Z][A-Za-z]+):(\d+)(?::\d+)?\)?/);
  return m ? m[1] + ':' + m[2] : '';
}

/** Remembers when a trigger last ran (shown in the status). */
function markRun_(handler) {
  try {
    PropertiesService.getScriptProperties().setProperty('RUN_' + handler, nowIso_());
  } catch (e) {
    /* only for the status page */
  }
}

/**
 * {message, where?, route?, build?} from the app: an error in the browser. Anyone may report one
 * (most visitors don't sign in), so the shape is strict and all devices together get a small budget.
 */
function actionLogClient_(args) {
  var message = cleanText_(args.message, 'message', { min: 1, max: 300 });
  var where = cleanText_(args.where, 'where', { max: 120 });
  var route = cleanText_(args.route, 'route', { max: 30 });
  var build = cleanText_(args.build, 'build', { max: 20 });
  if (route && !/^[a-zA-Z]+$/.test(route)) throw apiError_('invalid_input', 'Unknown route.');
  if (build && !/^[0-9A-Za-z.:-]+$/.test(build)) throw apiError_('invalid_input', 'Bad build.');
  var cache = CacheService.getScriptCache();
  var bucket = 'clog:' + Math.floor(Date.now() / 600000);
  var n = Number(cache.get(bucket)) || 0;
  if (n >= CLIENT_LOG_PER_10_MIN) return { logged: false };
  cache.put(bucket, String(n + 1), 900);
  logError_('client', route || 'app', message, [where, build].filter(Boolean).join(' · '));
  return { logged: true };
}

/** Health check for the admin: tabs and columns, triggers, email quota, revisions and the error log. */
function actionAdminStatus_(args, ctx) {
  requireAdmin_(ctx);
  var props = PropertiesService.getScriptProperties().getProperties();
  var ss = SpreadsheetApp.openById(sheetId_());
  var sheets = {};
  ss.getSheets().forEach(function (s) { sheets[s.getName()] = s; });
  var names = Object.keys(SCHEMA);
  var present = names.filter(function (n) { return sheets[n]; });
  var headers = {};
  if (present.length) {
    var res = Sheets.Spreadsheets.Values.batchGet(sheetId_(), {
      ranges: present.map(function (n) { return quoteTab_(n) + '!1:1'; })
    });
    (res.valueRanges || []).forEach(function (vr, i) { headers[present[i]] = ((vr.values || [])[0] || []).map(String); });
  }
  var tabs = names.map(function (n) {
    if (!sheets[n]) return { name: n, missing: true, rows: 0, missingCols: SCHEMA[n].cols.slice() };
    var header = headers[n] || [];
    return {
      name: n,
      rows: Math.max(0, sheets[n].getLastRow() - 1),
      missingCols: SCHEMA[n].cols.filter(function (c) { return header.indexOf(c) === -1; })
    };
  });
  var triggers = {};
  ScriptApp.getProjectTriggers().forEach(function (t) {
    triggers[t.getHandlerFunction()] = String(t.getEventType());
  });
  var jobs = EXPECTED_TRIGGERS.map(function (h) {
    return { handler: h, installed: !!triggers[h], type: triggers[h] || '', lastRun: props['RUN_' + h] || '' };
  });
  return {
    version: API_VERSION,
    serverTime: nowIso_(),
    revs: { main: Number(props.REV) || 0, prices: Number(props.PREV) || 0, epoch: props.EPOCH || '' },
    mailQuota: MailApp.getRemainingDailyQuota(),
    setupNeeded: jobs.some(function (j) { return !j.installed; }) || !props.TOKEN_PEPPER,
    tabs: tabs,
    jobs: jobs,
    errors: readErrorLog_(),
    errorsMailedAt: props.ERRLOG_MAILED || ''
  };
}

function actionAdminClearErrors_(args, ctx) {
  requireAdmin_(ctx);
  withScriptLock_(function () {
    PropertiesService.getScriptProperties().deleteProperty(ERRLOG_KEY);
  });
  return { errors: [] };
}

/* ---------- daily email about new errors (from the daily trigger) ---------- */

var ERROR_MAIL = {
  en: {
    subject: function (n) { return 'MolEats: ' + n + (n === 1 ? ' new error' : ' new errors'); },
    intro: 'These errors happened since the last email:',
    server: 'Server', client: 'App', times: '×',
    more: function (n) { return '… and ' + n + ' more in the app.'; },
    open: 'Open the status page'
  },
  de: {
    subject: function (n) { return 'MolEats: ' + n + (n === 1 ? ' neuer Fehler' : ' neue Fehler'); },
    intro: 'Diese Fehler sind seit der letzten E-Mail aufgetreten:',
    server: 'Server', client: 'App', times: '×',
    open: 'Statusseite öffnen'
  }
};

function mailErrorDigest_() {
  var props = PropertiesService.getScriptProperties();
  var since = props.getProperty('ERRLOG_MAILED') || '';
  var fresh = readErrorLog_().filter(function (e) { return String(e.l) > since; });
  if (!fresh.length) return;
  var admin = adminUser_();
  if (!admin || MailApp.getRemainingDailyQuota() < 10) return; // sign-in emails come first
  var t = ERROR_MAIL[admin.lang === 'de' ? 'de' : 'en'];
  var parts = [{ text: t.intro }];
  fresh.slice(0, 20).forEach(function (e) {
    parts.push({ small: (e.k === 'client' ? t.client : t.server) + ' · ' + e.a + ' · ' + e.n + t.times + (e.d ? ' · ' + e.d : '') }, { quote: e.m });
  });
  if (fresh.length > 20) parts.push({ small: t.more(fresh.length - 20) });
  parts.push({ button: { url: appUrl_('/admin'), label: t.open } });
  sendParts_(admin.email, t.subject(fresh.length), parts);
  // the newest entry mailed, not "now": an error logged while this ran is in the next email
  var newest = fresh.reduce(function (m, e) { return String(e.l) > m ? String(e.l) : m; }, since);
  props.setProperty('ERRLOG_MAILED', newest);
}
