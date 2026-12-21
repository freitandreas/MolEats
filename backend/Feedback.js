/**
 * MolEats backend – members' feedback on the app: bugs, ideas, praise and questions, per area
 * (or an idea for a new feature). Kept in the private Feedback tab; the admin reads it in the app
 * and gets one digest email a day when there is something new.
 */

var FEEDBACK_AREAS = ['places', 'menus', 'recipes', 'nutrition', 'cook', 'plan', 'shopping', 'prices', 'devices', 'account', 'app', 'new'];
var FEEDBACK_KINDS = ['bug', 'idea', 'praise', 'question'];
var FEEDBACK_STATUSES = ['new', 'done'];
var FEEDBACK_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

function oneOf_(value, list, field) {
  if (typeof value !== 'string' || list.indexOf(value) === -1) throw apiError_('invalid_input', field + ': invalid.');
  return value;
}

function readFeedback_() {
  return withTab_('Feedback', function () {
    var tab = readTab_('Feedback');
    return tab.rows.map(function (r) { return rowToObject_('Feedback', tab.header, r); }).filter(function (f) { return f.id; });
  });
}

/** {clientId, area, kind, text, rating?, lang?} → {sent: true}. A retried request doesn't add a second row. */
function actionFeedbackSend_(args, ctx) {
  var user = requireUser_(ctx);
  var row = {
    id: 'fb' + cleanClientId_(args.clientId),
    userId: user.id,
    area: oneOf_(args.area, FEEDBACK_AREAS, 'Area'),
    kind: oneOf_(args.kind, FEEDBACK_KINDS, 'Kind'),
    text: cleanText_(args.text, 'Feedback', { min: 3, max: 2000, multiline: true }),
    lang: args.lang === undefined ? user.lang || 'en' : cleanLang_(args.lang),
    status: 'new'
  };
  if (args.rating !== undefined && args.rating !== null) row.rating = intInRange_(args.rating, 1, 5, 'Rating');
  withScriptLock_(function () {
    var all = readFeedback_();
    if (all.some(function (f) { return f.id === row.id; })) return;
    var dayAgo = Date.now() - DAY_MS;
    var today = all.filter(function (f) { return f.userId === user.id && Date.parse(f.createdAt) > dayAgo; }).length;
    if (today >= FEEDBACK_PER_USER_PER_DAY) throw apiError_('rate_limited', 'That’s a lot of feedback for one day. Thank you – please continue tomorrow.');
    row.createdAt = row.updatedAt = nowIso_();
    appendRows_('Feedback', [row]);
  });
  return { sent: true };
}

/** All feedback, newest first, with the sender's name. */
function actionAdminFeedback_(args, ctx) {
  requireAdmin_(ctx);
  var names = {};
  usersAll_().forEach(function (u) { names[u.id] = u.name; });
  var list = readFeedback_().map(function (f) {
    return {
      id: String(f.id), userId: f.userId || '', name: names[f.userId] || '', area: f.area || '', kind: f.kind || '',
      rating: Number(f.rating) || null, text: String(f.text || ''), lang: f.lang || '', status: f.status === 'done' ? 'done' : 'new',
      createdAt: String(f.createdAt || '')
    };
  });
  list.sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
  return { feedback: list.slice(0, 500) };
}

/** {id, status: new|done}. */
function actionAdminFeedbackStatus_(args, ctx) {
  requireAdmin_(ctx);
  if (typeof args.id !== 'string' || !FEEDBACK_ID_RE.test(args.id)) throw apiError_('invalid_input', 'Feedback: invalid.');
  var status = oneOf_(args.status, FEEDBACK_STATUSES, 'Status');
  withScriptLock_(function () {
    withTab_('Feedback', function () { updateRows_('Feedback', [{ id: args.id, status: status, updatedAt: nowIso_() }]); });
  });
  return { id: args.id, status: status };
}

/* ---------- daily digest for the admin (from the daily trigger) ---------- */

var FEEDBACK_MAIL = {
  en: {
    subject: function (n) { return 'MolEats: ' + n + ' new feedback'; },
    intro: 'New feedback from the group:',
    open: 'Open in the app',
    kinds: { bug: 'Bug', idea: 'Idea', praise: 'Praise', question: 'Question' }
  },
  de: {
    subject: function (n) { return 'MolEats: ' + n + ' neue Rückmeldungen'; },
    intro: 'Neue Rückmeldungen aus der Gruppe:',
    open: 'In der App öffnen',
    kinds: { bug: 'Fehler', idea: 'Idee', praise: 'Lob', question: 'Frage' }
  }
};

function mailFeedbackDigest_() {
  var fresh = readFeedback_().filter(function (f) { return !f.mailedAt && f.status !== 'done'; });
  if (!fresh.length) return;
  var admin = adminUser_();
  if (!admin || MailApp.getRemainingDailyQuota() < 10) return; // sign-in emails come first
  var t = FEEDBACK_MAIL[admin.lang === 'de' ? 'de' : 'en'];
  var names = {};
  usersAll_().forEach(function (u) { names[u.id] = u.name; });
  var parts = [{ text: t.intro }];
  fresh.slice(0, 30).forEach(function (f) {
    var head = (t.kinds[f.kind] || f.kind) + ' · ' + f.area + (f.rating ? ' · ' + f.rating + '/5' : '') + ' · ' + (names[f.userId] || '?');
    parts.push({ small: head }, { quote: String(f.text || '').slice(0, 600) });
  });
  parts.push({ button: { url: appUrl_('/admin'), label: t.open } });
  sendParts_(admin.email, t.subject(fresh.length), parts);
  var now = nowIso_();
  withScriptLock_(function () {
    updateRows_('Feedback', fresh.map(function (f) { return { id: f.id, mailedAt: now }; }));
  });
}
