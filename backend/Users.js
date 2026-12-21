/** MolEats backend – user lookups (private data, cached briefly). */

var USERS_CACHE_KEY = 'users:all';

/** All user rows including private columns. Cached 10 min; cleared on every Users write. */
function usersAll_(fresh) {
  var cache = CacheService.getScriptCache();
  if (!fresh) {
    var hit = cache.get(USERS_CACHE_KEY);
    if (hit) {
      try { return JSON.parse(hit); } catch (e) { /* rebuild */ }
    }
  }
  var tab = readTab_('Users');
  var list = tab.rows
    .map(function (r) { return rowToObject_('Users', tab.header, r); })
    .filter(function (u) { return u.id; });
  try { cache.put(USERS_CACHE_KEY, JSON.stringify(list), 600); } catch (e) { /* too big: skip cache */ }
  return list;
}

function clearUsersCache_() {
  CacheService.getScriptCache().remove(USERS_CACHE_KEY);
}

function userByEmail_(email, fresh) {
  var e = String(email || '').toLowerCase();
  return usersAll_(fresh).filter(function (u) { return String(u.email || '').toLowerCase() === e && !u.deleted; })[0] || null;
}

function userById_(id, fresh) {
  return usersAll_(fresh).filter(function (u) { return u.id === id && !u.deleted; })[0] || null;
}

function adminUser_() {
  var adminEmail = String(prop_('ADMIN_EMAIL') || '').trim().toLowerCase();
  var admins = usersAll_().filter(function (u) { return u.role === 'admin' && !u.deleted; });
  return admins.filter(function (u) { return String(u.email).toLowerCase() === adminEmail; })[0] || admins[0] || null;
}

function isNameTaken_(name, exceptId, users) {
  var n = String(name).toLowerCase();
  return (users || usersAll_(true)).some(function (u) {
    return u.id !== exceptId && !u.deleted && u.status !== 'rejected' && String(u.name || '').toLowerCase() === n;
  });
}

/** What a signed-in user gets about themselves (never sent to anyone else). */
function meView_(u) {
  return {
    id: u.id, rev: u.rev, email: u.email, name: u.name, role: u.role || 'member', status: u.status,
    lang: u.lang || 'en', avatarPhotoId: u.avatarPhotoId || '', avatar: u.avatar && typeof u.avatar === 'object' ? u.avatar : null,
    saved: Array.isArray(u.saved) ? u.saved : [], notify: notifyView_(u)
  };
}

/** Users who are pending or were rejected never appear in the public data. */
function isUserHidden_(u) {
  return u.status === 'pending' || u.status === 'rejected';
}
