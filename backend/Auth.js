/**
 * MolEats backend – accounts: join requests, sign-in links and codes, sessions.
 *
 * Every secret handed out (sign-in link, welcome link, review link, session) has the form
 *   <rowId>.<64 random hex>.<MAC>
 * The MAC (HMAC with the pepper) lets the server reject forged tokens without reading the sheet;
 * the sheet stores only an HMAC of the secret, so a leaked sheet reveals no usable token.
 * Six-digit codes are stored as HMACs too and allow CODE_MAX_ATTEMPTS guesses per email.
 */

var TOKEN_RE = /^([a-z][0-9a-f]{15})\.([0-9a-f]{64})\.([A-Za-z0-9_-]{22})$/;
var SESSION_CACHE_S = 600;
var DAY_MS = 864e5;
var LINK_TYPES = ['signin', 'welcome'];
var TOKEN_PREFIX = { signin: 'l', welcome: 'w', approval: 'r', session: 's' };

/* ---------- token rows ---------- */

function readAuthTokens_() {
  var tab = readTab_('AuthTokens');
  return tab.rows
    .map(function (r) { return rowToObject_('AuthTokens', tab.header, r); })
    .filter(function (t) { return t.id; });
}

function tokenMac_(idAndSecret) {
  return hashSecret_('mac:' + idAndSecret).slice(0, 22);
}

/** New token row (not yet stored) and the secret to hand out. */
function newAuthToken_(type, fields, ttlMs) {
  var now = Date.now();
  var id = TOKEN_PREFIX[type] + Utilities.getUuid().replace(/-/g, '').slice(0, 15);
  var core = id + '.' + randomToken_();
  var row = {
    id: id, rev: 0, type: type, tokenHash: hashSecret_(core), userId: fields.userId || '', email: fields.email || '',
    expiresAt: new Date(now + ttlMs).toISOString(), attempts: 0, createdAt: new Date(now).toISOString()
  };
  var code = null;
  if (fields.withCode) {
    code = sixDigitCode_();
    row.codeHash = hashSecret_('code:' + id + ':' + code);
  }
  return { row: row, token: core + '.' + tokenMac_(core), code: code };
}

/** {id, core} if the token is well-formed and was issued by this server, else null. No sheet access. */
function parseToken_(token) {
  var m = typeof token === 'string' ? TOKEN_RE.exec(token) : null;
  if (!m) return null;
  var core = m[1] + '.' + m[2];
  return tokenMac_(core) === m[3] ? { id: m[1], core: core } : null;
}

/** Looks up a one-time token row; checks type and secret. Returns the row (maybe used/expired) or null. */
function findTokenRow_(token, types, rows) {
  var p = parseToken_(token);
  if (!p) return null;
  var hash = hashSecret_(p.core);
  return (rows || readAuthTokens_()).filter(function (t) {
    return t.id === p.id && types.indexOf(t.type) !== -1 && t.tokenHash === hash;
  })[0] || null;
}

function checkLinkRow_(t) {
  if (!t) throw apiError_('link_invalid', 'This link is not valid.');
  if (t.usedAt) throw apiError_('link_used', 'This link was already used.');
  if (isExpired_(t.expiresAt)) throw apiError_('link_expired', 'This link has expired.');
}

/* ---------- join + sign-in ---------- */

/** Step 1 of signing in. Tells the app what to show next; sends the email when the account is active. */
function actionAuthRequest_(args) {
  var email = cleanEmail_(args.email);
  var user = userByEmail_(email);
  if (!user) return { status: 'unknown' };
  if (user.status === 'pending') return { status: 'pending' };
  if (user.status !== 'active') return { status: 'not_allowed' };
  var lang = args.lang === 'de' || args.lang === 'en' ? args.lang : user.lang;
  ensureMailQuota_();

  var issued = withScriptLock_(function () {
    var hourAgo = Date.now() - 3600e3;
    var recent = readAuthTokens_().filter(function (t) {
      return t.type === 'signin' && Date.parse(t.createdAt) > hourAgo;
    });
    var mine = recent.filter(function (t) { return t.email === email; }).length;
    if (mine >= SIGNIN_EMAILS_PER_HOUR || recent.length >= SIGNIN_EMAILS_PER_HOUR_TOTAL) {
      throw apiError_('rate_limited', 'Too many sign-in emails. Use the last one or try again in an hour.');
    }
    var s = newAuthToken_('signin', { userId: user.id, email: email, withCode: true }, SIGNIN_TTL_MIN * 60e3);
    appendRows_('AuthTokens', [s.row]);
    return s;
  });
  sendSignInMail_(user, lang, issued.token, issued.code, mailText_(lang).minutes(SIGNIN_TTL_MIN));
  return { status: 'sent' };
}

/** Request to join: creates a pending user (not public) and emails the admin a one-time review link. */
function actionAuthJoin_(args) {
  var email = cleanEmail_(args.email);
  var name = cleanText_(args.name, 'Name', { min: 2, max: 40 });
  var note = cleanText_(args.note, 'Note', { max: 300, multiline: true });
  var lang = cleanLang_(args.lang);
  var existing = userByEmail_(email);
  if (existing) return { status: existing.status === 'active' ? 'exists' : existing.status === 'pending' ? 'pending' : 'not_allowed' };
  var admin = adminUser_();
  if (!admin) throw new Error('No admin user. Run setup().');
  ensureMailQuota_();

  // No revision bump: pending users are private, devices have nothing to fetch.
  var created = withScriptLock_(function () {
    var users = usersAll_(true);
    var again = users.filter(function (u) { return String(u.email).toLowerCase() === email && !u.deleted; })[0];
    if (again) return { status: again.status === 'active' ? 'exists' : again.status === 'pending' ? 'pending' : 'not_allowed' };
    if (isNameTaken_(name, null, users)) throw apiError_('name_taken', 'This name is already taken.');
    var dayAgo = Date.now() - DAY_MS;
    var recent = users.filter(function (u) { return u.status === 'pending' && Date.parse(u.createdAt) > dayAgo; });
    if (recent.length >= JOIN_REQUESTS_PER_DAY) {
      throw apiError_('rate_limited', 'Too many join requests today. Please try again tomorrow.');
    }
    var now = nowIso_();
    var user = {
      id: 'u' + Utilities.getUuid().replace(/-/g, '').slice(0, 9), rev: getState_().rev, email: email, name: name,
      lang: lang, role: 'member', status: 'pending', requestNote: note,
      createdAt: now, createdBy: '', updatedAt: now, updatedBy: '', deleted: false
    };
    appendRows_('Users', [user]);
    clearUsersCache_();
    var s = newAuthToken_('approval', { userId: user.id, email: email }, APPROVAL_TTL_D * DAY_MS);
    appendRows_('AuthTokens', [s.row]);
    return { user: user, token: s.token };
  });
  if (created.status) return { status: created.status };
  sendJoinRequestMail_(admin, created.user, created.token);
  return { status: 'requested' };
}

/** Sign-in link from an email → new session. */
function actionAuthVerifyLink_(args) {
  if (!parseToken_(args.token)) throw apiError_('link_invalid', 'This link is not valid.');
  return withScriptLock_(function () {
    var t = findTokenRow_(args.token, LINK_TYPES);
    checkLinkRow_(t);
    return startSession_(t);
  });
}

/** Six-digit code from the email (for installed apps that don't receive the link) → new session. */
function actionAuthVerifyCode_(args) {
  var email = cleanEmail_(args.email);
  var code = String(args.code || '').replace(/\D/g, '');
  if (code.length !== 6) throw apiError_('code_wrong', 'The code has 6 digits.');
  return withScriptLock_(function () {
    var active = readAuthTokens_().filter(function (t) {
      return LINK_TYPES.indexOf(t.type) !== -1 && t.email === email && t.codeHash && !t.usedAt &&
        !isExpired_(t.expiresAt) && (Number(t.attempts) || 0) < CODE_MAX_ATTEMPTS;
    });
    if (!active.length) throw apiError_('code_expired', 'This code is no longer valid. Request a new email.');
    var match = active.filter(function (t) { return hashSecret_('code:' + t.id + ':' + code) === t.codeHash; })[0];
    if (!match) {
      // Every active code for this email loses one attempt (the link in the email keeps working).
      updateRows_('AuthTokens', active.map(function (t) { return { id: t.id, attempts: (Number(t.attempts) || 0) + 1 }; }));
      var left = Math.max.apply(null, active.map(function (t) { return CODE_MAX_ATTEMPTS - (Number(t.attempts) || 0) - 1; }));
      throw apiError_('code_wrong', 'Wrong code.', { attemptsLeft: Math.max(0, left) });
    }
    return startSession_(match);
  });
}

/** Marks the one-time token used and creates a session. Call under the script lock. */
function startSession_(t) {
  var user = userById_(t.userId, true);
  if (!user || user.status !== 'active') throw apiError_('not_allowed', 'This account is not active.');
  var now = nowIso_();
  var s = newAuthToken_('session', { userId: user.id, email: user.email }, SESSION_TTL_D * DAY_MS);
  updateRows_('AuthTokens', [{ id: t.id, usedAt: now }]);
  appendRows_('AuthTokens', [s.row]);
  updateRows_('Users', [{ id: user.id, lastSeenAt: now }]); // private column: no revision bump
  clearUsersCache_();
  return { token: s.token, me: meView_(user) };
}

/* ---------- sessions ---------- */

/**
 * Session for a token → {id, userId, exp} or null. Forged tokens never reach the sheet; valid ones are
 * cached for SESSION_CACHE_S (revocation removes the cache entry).
 */
function findSession_(token) {
  var p = parseToken_(token);
  if (!p || p.id.charAt(0) !== TOKEN_PREFIX.session) return null;
  var cache = CacheService.getScriptCache();
  var key = 'sess:' + p.id;
  var hit = cache.get(key);
  if (hit) {
    try {
      var c = JSON.parse(hit);
      return c && c.userId ? c : null;
    } catch (e) { /* reload */ }
  }
  var hash = hashSecret_(p.core);
  var row = readAuthTokens_().filter(function (t) {
    return t.id === p.id && t.type === 'session' && t.tokenHash === hash;
  })[0];
  var s = row && !row.usedAt ? { id: row.id, userId: row.userId, exp: row.expiresAt } : null;
  cache.put(key, JSON.stringify(s || {}), SESSION_CACHE_S);
  return s;
}

/** The signed-in user for ctx.token, or null. Extends the session (at most daily). */
function currentUser_(ctx) {
  var s = ctx && ctx.token ? findSession_(ctx.token) : null;
  if (!s || isExpired_(s.exp)) return null;
  var user = userById_(s.userId);
  if (!user) return null;
  if (Date.parse(s.exp) - Date.now() < (SESSION_TTL_D - 1) * DAY_MS) extendSession_(s, user);
  return user;
}

function extendSession_(s, user) {
  try {
    withScriptLock_(function () {
      var now = nowIso_();
      var exp = new Date(Date.now() + SESSION_TTL_D * DAY_MS).toISOString();
      updateRows_('AuthTokens', [{ id: s.id, expiresAt: exp }]);
      updateRows_('Users', [{ id: user.id, lastSeenAt: now }]);
      clearUsersCache_();
      CacheService.getScriptCache().put('sess:' + s.id, JSON.stringify({ id: s.id, userId: s.userId, exp: exp }), SESSION_CACHE_S);
    });
  } catch (e) {
    console.warn('Session extension skipped: ' + e.message); // the request itself still works
  }
}

function requireUser_(ctx) {
  if (!ctx || !ctx.token) throw apiError_('unauthorized', 'Please sign in.');
  var user = currentUser_(ctx);
  if (!user) throw apiError_('unauthorized', 'Your session has ended. Please sign in again.');
  if (user.status !== 'active') throw apiError_('not_allowed', 'This account is not active.');
  return user;
}

function requireAdmin_(ctx) {
  var user = requireUser_(ctx);
  if (user.role !== 'admin') throw apiError_('forbidden', 'Only the admin can do this.');
  return user;
}

/** Ends sessions: one by id, or all of a user. Caller must NOT hold the script lock. */
function revokeSessions_(userId, onlyId) {
  return withScriptLock_(function () {
    var now = nowIso_();
    var rows = readAuthTokens_().filter(function (t) {
      return t.type === 'session' && !t.usedAt && t.userId === userId && (!onlyId || t.id === onlyId);
    });
    if (!rows.length) return 0;
    updateRows_('AuthTokens', rows.map(function (t) { return { id: t.id, usedAt: now }; }));
    var cache = CacheService.getScriptCache();
    cache.removeAll(rows.map(function (t) { return 'sess:' + t.id; }));
    return rows.length;
  });
}

function actionAuthSignOut_(args, ctx) {
  var s = ctx.token ? findSession_(ctx.token) : null;
  if (s) revokeSessions_(s.userId, s.id);
  return { signedOut: true };
}

function actionAuthSignOutAll_(args, ctx) {
  var user = requireUser_(ctx);
  return { signedOut: revokeSessions_(user.id) };
}

/* ---------- daily cleanup (time trigger, installed by setup) ---------- */

/** Drops ended sessions and one-time tokens 2 days after they expired. Rewrites values in place (no row deletes). */
function cleanupAuthTokens() {
  withScriptLock_(function () {
    var tab = readTab_('AuthTokens');
    var now = Date.now();
    var keep = tab.rows.filter(function (r) {
      var t = rowToObject_('AuthTokens', tab.header, r);
      if (!t.id) return false;
      var exp = Date.parse(t.expiresAt) || 0;
      if (t.type === 'session') return !t.usedAt && exp > now;
      return exp > now - 2 * DAY_MS;
    });
    if (keep.length === tab.rows.length) return;
    var width = tab.header.length;
    var pad = function (r) {
      var out = r.slice(0, width);
      while (out.length < width) out.push('');
      return out;
    };
    var values = keep.map(pad);
    while (values.length < tab.rows.length) values.push(pad([]));
    Sheets.Spreadsheets.Values.update({ values: values }, sheetId_(), quoteTab_('AuthTokens') + '!A2', { valueInputOption: 'RAW' });
    console.log('AuthTokens cleanup: removed ' + (tab.rows.length - keep.length) + ', kept ' + keep.length);
  });
}
