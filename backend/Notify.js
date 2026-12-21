/**
 * MolEats backend – the notification centre's server side.
 *
 * Notifications are not stored. The app works them out from the data it already syncs
 * (frontend/src/domain/notifications.ts), and notesFor_ applies the same rules here for the emails.
 * Per member only the private Users.notify column is kept:
 *   {personal: 'hourly'|'daily'|'off', news: 'daily'|'weekly'|'off', seenAt, mailed: {personal, news}}
 * seenAt is the newest notification the member has looked at (all their devices agree on it);
 * mailed holds the newest item each email kind has sent, so nothing is mailed twice.
 */

var NOTIFY_PERSONAL = ['hourly', 'daily', 'off'];
var NOTIFY_NEWS = ['daily', 'weekly', 'off'];
var NOTIFY_TZ = 'Europe/Vienna'; // as appsscript.json
var NOTIFY_DIGEST_HOUR = 18; // daily and weekly emails (weekly: Sunday)
var NOTIFY_RESERVE = 30; // emails of the daily quota kept for sign-ins
var NOTIFY_LOOKBACK_D = 7; // an email never reaches further back
var NOTIFY_LINES = 15;
var NOTIFY_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

function isoTime_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString();
  var s = String(v || '');
  return NOTIFY_TIME.test(s) && !isNaN(Date.parse(s)) ? new Date(Date.parse(s)).toISOString() : '';
}

/** The member's settings with defaults; seenAt starts when they joined. */
function notifyOf_(u) {
  var n = u.notify && typeof u.notify === 'object' ? u.notify : {};
  var mailed = n.mailed && typeof n.mailed === 'object' ? n.mailed : {};
  return {
    personal: NOTIFY_PERSONAL.indexOf(n.personal) !== -1 ? n.personal : 'hourly',
    news: NOTIFY_NEWS.indexOf(n.news) !== -1 ? n.news : 'daily',
    seenAt: isoTime_(n.seenAt) || isoTime_(u.approvedAt) || isoTime_(u.createdAt),
    mailed: { personal: isoTime_(mailed.personal), news: isoTime_(mailed.news) }
  };
}

/** What the member's own devices get (meView_). */
function notifyView_(u) {
  var s = notifyOf_(u);
  return { personal: s.personal, news: s.news, seenAt: s.seenAt };
}

/** Stored form: only known keys, only what was chosen or happened. */
function notifyStored_(u, patch) {
  var n = u.notify && typeof u.notify === 'object' ? u.notify : {};
  var s = notifyOf_(u);
  var out = {};
  if (NOTIFY_PERSONAL.indexOf(n.personal) !== -1) out.personal = n.personal;
  if (NOTIFY_NEWS.indexOf(n.news) !== -1) out.news = n.news;
  if (isoTime_(n.seenAt)) out.seenAt = s.seenAt;
  if (s.mailed.personal || s.mailed.news) out.mailed = s.mailed;
  Object.keys(patch).forEach(function (k) { out[k] = patch[k]; });
  return out;
}

function writeNotify_(userId, patchFn) {
  return withScriptLock_(function () {
    var fresh = userById_(userId, true);
    if (!fresh) throw apiError_('not_found', 'Account not found.');
    var patch = patchFn(fresh);
    if (patch) {
      fresh.notify = notifyStored_(fresh, patch);
      updateRows_('Users', [{ id: fresh.id, notify: fresh.notify }]); // private column: no new revision
      clearUsersCache_();
    }
    return { notify: notifyView_(fresh) };
  });
}

/** {at}: the newest notification the member has seen. Only moves forward and never past now. */
function actionNotifySeen_(args, ctx) {
  var user = requireUser_(ctx);
  var at = isoTime_(typeof args.at === 'string' ? args.at : '');
  if (!at) throw apiError_('invalid_input', 'Bad time.');
  var now = nowIso_();
  if (at > now) at = now;
  return writeNotify_(user.id, function (u) {
    return at > notifyOf_(u).seenAt ? { seenAt: at } : null;
  });
}

/** {personal?, news?}: how often the member gets emails. */
function actionNotifySettings_(args, ctx) {
  var user = requireUser_(ctx);
  var patch = {};
  if (args.personal !== undefined) {
    if (NOTIFY_PERSONAL.indexOf(args.personal) === -1) throw apiError_('invalid_input', 'Unknown setting.');
    patch.personal = args.personal;
  }
  if (args.news !== undefined) {
    if (NOTIFY_NEWS.indexOf(args.news) === -1) throw apiError_('invalid_input', 'Unknown setting.');
    patch.news = args.news;
  }
  if (!Object.keys(patch).length) throw apiError_('invalid_input', 'Nothing to change.');
  return writeNotify_(user.id, function () { return patch; });
}

/* ---------- the rules (same as frontend/src/domain/notifications.ts) ---------- */

function notifyData_(snap) {
  return {
    places: snapRows_(snap, 'Places'), recipes: snapRows_(snap, 'Recipes'), menus: snapRows_(snap, 'Menus'),
    comments: snapRows_(snap, 'Comments'), ratings: snapRows_(snap, 'Ratings'), dishes: snapRows_(snap, 'Dishes')
  };
}

/** Everything for userId after `since` (ISO), newest first: {id, kind, personal, at, actorId, targetType, targetId, text?, stars?, recipeId?}. */
function notesFor_(userId, d, since) {
  function fresh(rows) { // only what a member did: rows from setup or imports have no author
    return rows.filter(function (r) { return !r.deleted && (r.createdBy || r.userId) && isoTime_(r.createdAt) > since; });
  }
  var placeBy = {};
  var recipeBy = {};
  d.places.forEach(function (p) { if (!p.deleted) placeBy[p.id] = p.createdBy; });
  d.recipes.forEach(function (r) { if (!r.deleted) recipeBy[r.id] = r.createdBy; });
  function mine(type, id) {
    if (type === 'place') return placeBy[id] === userId;
    if (type === 'recipe') return recipeBy[id] === userId;
    if (type === 'dish') return placeBy[String(id).split('.')[0]] === userId;
    return false;
  }
  function target(type) { return type === 'recipe' || type === 'dish' ? type : 'place'; }
  var joined = {}; // thread → the member's first comment there
  d.comments.forEach(function (c) {
    if (c.deleted || c.createdBy !== userId || c.kind === 'variation') return;
    var thread = c.parentId || c.id;
    var at = isoTime_(c.createdAt);
    if (!joined[thread] || at < joined[thread]) joined[thread] = at;
  });

  var out = [];
  fresh(d.comments).forEach(function (c) {
    if (c.createdBy === userId) return;
    var at = isoTime_(c.createdAt);
    var base = { at: at, actorId: c.createdBy, targetType: target(c.targetType), targetId: c.targetId, text: c.text || '' };
    if (c.parentId && joined[c.parentId] && joined[c.parentId] < at) {
      out.push(notifyNote_(base, 'reply:' + c.id, 'reply', true));
    } else if (mine(c.targetType, c.targetId)) {
      var variation = c.kind === 'variation';
      var note = notifyNote_(base, (variation ? 'variation:' : 'comment:') + c.id, variation ? 'variation' : 'comment', true);
      if (variation && c.data && typeof c.data.recipeId === 'string') note.recipeId = c.data.recipeId;
      out.push(note);
    }
  });
  fresh(d.ratings).forEach(function (r) {
    if (r.userId === userId || !mine(r.targetType, r.targetId)) return;
    out.push(notifyNote_({ at: isoTime_(r.createdAt), actorId: r.userId, targetType: target(r.targetType), targetId: r.targetId, stars: Number(r.overall) || 0 },
      'rating:' + r.id, 'rating', true));
  });
  fresh(d.places).forEach(function (p) {
    if (p.createdBy !== userId) out.push(notifyNote_({ at: isoTime_(p.createdAt), actorId: p.createdBy, targetType: 'place', targetId: p.id }, 'place:' + p.id, 'place', false));
  });
  fresh(d.recipes).forEach(function (r) {
    if (r.createdBy === userId || (r.parentId && recipeBy[r.parentId] === userId)) return; // a variation of theirs is personal
    out.push(notifyNote_({ at: isoTime_(r.createdAt), actorId: r.createdBy, targetType: 'recipe', targetId: r.id }, 'recipe:' + r.id, 'recipe', false));
  });
  fresh(d.menus).forEach(function (m) {
    if (m.createdBy !== userId) out.push(notifyNote_({ at: isoTime_(m.createdAt), actorId: m.createdBy, targetType: 'place', targetId: m.placeId }, 'menu:' + m.id, 'menu', false));
  });
  return out.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1; });
}

function notifyNote_(base, id, kind, personal) {
  base.id = id;
  base.kind = kind;
  base.personal = personal;
  return base;
}

/* ---------- emails (hourly time trigger, installed by setup) ---------- */

var NOTIFY_MAIL = {
  en: {
    subject: function (n) { return 'MolEats: ' + n + (n === 1 ? ' update' : ' updates'); },
    personal: 'On your contributions', news: 'New in the group',
    comment: function (a, t, x) { return a + ' commented on ' + t + x; },
    reply: function (a, t, x) { return a + ' replied on ' + t + x; },
    variation: function (a, t, v) { return a + ' made a variation of ' + t + (v ? ': ' + v : ''); },
    rating: function (a, t, s) { return a + ' rated ' + t + ' ' + s + ' ★'; },
    place: function (a, t) { return a + ' added the restaurant ' + t; },
    recipe: function (a, t) { return a + ' added the recipe ' + t; },
    menu: function (a, t) { return a + ' added a menu for ' + t; },
    quote: function (s) { return ': “' + s + '”'; },
    someone: 'Someone', something: 'something',
    more: function (n) { return 'and ' + n + ' more'; },
    open: 'Open notifications',
    settings: 'Choose how often you get these emails'
  },
  de: {
    subject: function (n) { return 'MolEats: ' + n + (n === 1 ? ' Neuigkeit' : ' Neuigkeiten'); },
    personal: 'Zu deinen Beiträgen', news: 'Neu in der Gruppe',
    comment: function (a, t, x) { return a + ' hat ' + t + ' kommentiert' + x; },
    reply: function (a, t, x) { return a + ' hat bei ' + t + ' geantwortet' + x; },
    variation: function (a, t, v) { return a + ' hat eine Variante von ' + t + ' erstellt' + (v ? ': ' + v : ''); },
    rating: function (a, t, s) { return a + ' hat ' + t + ' mit ' + s + ' ★ bewertet'; },
    place: function (a, t) { return a + ' hat das Restaurant ' + t + ' hinzugefügt'; },
    recipe: function (a, t) { return a + ' hat das Rezept ' + t + ' hinzugefügt'; },
    menu: function (a, t) { return a + ' hat eine Speisekarte für ' + t + ' hinzugefügt'; },
    quote: function (s) { return ': „' + s + '“'; },
    someone: 'Jemand', something: 'etwas',
    more: function (n) { return 'und ' + n + ' weitere'; },
    open: 'Benachrichtigungen öffnen',
    settings: 'Wähle, wie oft du diese E-Mails bekommst'
  }
};

function pickText_(v, lang) {
  if (v && typeof v === 'object') return String(v[lang] || v.en || v.de || '');
  return String(v || '');
}

function clip_(s, max) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/** One line of an email. */
function notifyLine_(n, d, lang, t, names) {
  var places = d.byId.places;
  var recipes = d.byId.recipes;
  var actor = names[n.actorId] || t.someone;
  var what;
  if (n.targetType === 'recipe') what = recipes[n.targetId] && pickText_(recipes[n.targetId].title, lang);
  else if (n.targetType === 'dish') {
    var ref = String(n.targetId).split('.');
    var dish = d.dishes.filter(function (x) { return !x.deleted && x.placeId === ref[0] && x.key === ref[1]; })[0];
    var dishName = dish && (pickText_(dish.name, lang) || dish.nameOrig);
    what = dishName && (dishName + (places[ref[0]] ? ' (' + places[ref[0]].name + ')' : ''));
  } else what = places[n.targetId] && places[n.targetId].name;
  what = clip_(what || t.something, 80);
  if (n.kind === 'comment' || n.kind === 'reply') return t[n.kind](actor, what, n.text ? t.quote(clip_(n.text, 120)) : '');
  if (n.kind === 'variation') return t.variation(actor, what, n.recipeId && recipes[n.recipeId] ? clip_(pickText_(recipes[n.recipeId].title, lang), 80) : '');
  if (n.kind === 'rating') return t.rating(actor, what, n.stars);
  return t[n.kind](actor, what);
}

function mailNotifications() {
  markRun_('mailNotifications');
  try {
    var now = new Date();
    notifyRun_(now, Number(Utilities.formatDate(now, NOTIFY_TZ, 'H')), Number(Utilities.formatDate(now, NOTIFY_TZ, 'u')));
  } catch (e) {
    console.error('Notification emails failed: ' + (e && e.stack ? e.stack : e));
    logError_('job', 'mailNotifications', (e && e.message) || String(e), errorWhere_(e));
  }
}

/**
 * Sends the emails that are due at this hour (hour 0–23 and weekday 1 = Monday … 7 = Sunday in
 * NOTIFY_TZ). Personal news hourly or at the digest hour; group news daily or on Sundays at the
 * digest hour. Returns the number of emails sent.
 */
function notifyRun_(now, hour, weekday) {
  var props = PropertiesService.getScriptProperties();
  var start = isoTime_(props.getProperty('NOTIFY_SINCE'));
  if (!start) { // the first run: start from here, no burst of old news
    props.setProperty('NOTIFY_SINCE', now.toISOString());
    return 0;
  }
  var digest = hour === NOTIFY_DIGEST_HOUR;
  var floor = new Date(now.getTime() - NOTIFY_LOOKBACK_D * DAY_MS).toISOString();
  if (start > floor) floor = start;

  var users = usersAll_(true);
  var names = {};
  users.forEach(function (u) { names[u.id] = u.name; });
  var due = users.filter(function (u) {
    if (u.deleted || u.status !== 'active' || !u.email) return false;
    var s = notifyOf_(u);
    return s.personal === 'hourly' || (digest && (s.personal === 'daily' || s.news === 'daily' || (s.news === 'weekly' && weekday === 7)));
  });
  if (!due.length) return 0;

  var d = notifyData_(snapshotNow_());
  d.byId = { places: {}, recipes: {} };
  d.places.forEach(function (p) { d.byId.places[p.id] = p; });
  d.recipes.forEach(function (r) { d.byId.recipes[r.id] = r; });

  var marks = [];
  for (var i = 0; i < due.length; i++) {
    var u = due[i];
    var s = notifyOf_(u);
    var wantPersonal = s.personal === 'hourly' || (s.personal === 'daily' && digest);
    var wantNews = digest && (s.news === 'daily' || (s.news === 'weekly' && weekday === 7));
    var base = s.seenAt > floor ? s.seenAt : floor;
    var pSince = s.mailed.personal > base ? s.mailed.personal : base;
    var nSince = s.mailed.news > base ? s.mailed.news : base;
    var notes = notesFor_(u.id, d, pSince < nSince ? pSince : nSince);
    var personal = wantPersonal ? notes.filter(function (n) { return n.personal && n.at > pSince; }) : [];
    var news = wantNews ? notes.filter(function (n) { return !n.personal && n.at > nSince; }) : [];
    if (!personal.length && !news.length) continue;
    if (MailApp.getRemainingDailyQuota() <= NOTIFY_RESERVE) break; // sign-ins come first
    var lang = u.lang === 'de' ? 'de' : 'en';
    var t = NOTIFY_MAIL[lang];
    var parts = [];
    var room = NOTIFY_LINES;
    [[personal, t.personal], [news, t.news]].forEach(function (group) {
      if (!group[0].length) return;
      var shown = group[0].slice(0, Math.max(1, room));
      room -= shown.length;
      var lines = shown.map(function (n) { return notifyLine_(n, d, lang, t, names); });
      if (group[0].length > shown.length) lines.push(t.more(group[0].length - shown.length));
      parts.push({ heading: group[1] }, { list: lines });
    });
    parts.push({ button: { url: appUrl_('/notifications'), label: t.open } }, { link: { url: appUrl_('/me'), label: t.settings } });
    try {
      sendParts_(u.email, t.subject(personal.length + news.length), parts);
    } catch (e) {
      logError_('job', 'mailNotifications', (e && e.message) || String(e), errorWhere_(e));
      continue;
    }
    marks.push({ id: u.id, personal: personal.length ? personal[0].at : '', news: news.length ? news[0].at : '' });
  }
  if (marks.length) {
    withScriptLock_(function () { // only the watermarks: settings may have changed meanwhile
      var rows = [];
      var byId = {};
      usersAll_(true).forEach(function (x) { byId[x.id] = x; });
      marks.forEach(function (m) {
        var fresh = byId[m.id];
        if (!fresh || fresh.deleted) return;
        var mailed = notifyOf_(fresh).mailed;
        if (m.personal > mailed.personal) mailed.personal = m.personal;
        if (m.news > mailed.news) mailed.news = m.news;
        rows.push({ id: fresh.id, notify: notifyStored_(fresh, { mailed: mailed }) });
      });
      if (rows.length) updateRows_('Users', rows);
      clearUsersCache_();
    });
  }
  return marks.length;
}
