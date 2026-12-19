/**
 * MolEats backend – admitting and managing users.
 * The review link from the join email is a one-time capability (7 days) that works without signing in;
 * everything else requires the admin's session.
 */

var USER_STATUSES = ['active', 'blocked', 'rejected'];

function adminUserView_(u) {
  return {
    id: u.id, name: u.name, email: u.email, role: u.role || 'member', status: u.status, lang: u.lang || '',
    requestNote: u.requestNote || '', avatarPhotoId: u.avatarPhotoId || '',
    createdAt: u.createdAt || '', approvedAt: u.approvedAt || '', lastSeenAt: u.lastSeenAt || ''
  };
}

/** {token} → the request behind a review link. */
function actionReviewInfo_(args) {
  var t = parseToken_(args.token) ? findTokenRow_(args.token, ['approval']) : null;
  if (!t) throw apiError_('link_invalid', 'This link is not valid.');
  var user = userById_(t.userId, true);
  if (!user) throw apiError_('link_invalid', 'This request no longer exists.');
  return {
    user: { name: user.name, email: user.email, requestNote: user.requestNote || '', createdAt: user.createdAt || '', status: user.status },
    used: !!t.usedAt,
    expired: isExpired_(t.expiresAt)
  };
}

/** {token, decision: 'approve' | 'reject'} */
function actionReviewDecide_(args) {
  if (args.decision !== 'approve' && args.decision !== 'reject') throw apiError_('invalid_input', 'Unknown decision.');
  if (!parseToken_(args.token)) throw apiError_('link_invalid', 'This link is not valid.');
  var t = withScriptLock_(function () {
    var row = findTokenRow_(args.token, ['approval']);
    checkLinkRow_(row);
    updateRows_('AuthTokens', [{ id: row.id, usedAt: nowIso_() }]);
    return row;
  });
  var user = userById_(t.userId, true);
  if (!user) throw apiError_('link_invalid', 'This request no longer exists.');
  if (user.status !== 'pending') return { status: user.status, mailed: false };
  var admin = adminUser_();
  return setUserStatus_(user, args.decision === 'approve' ? 'active' : 'rejected', admin ? admin.id : '');
}

function actionAdminUsers_(args, ctx) {
  requireAdmin_(ctx);
  var order = { pending: 0, active: 1, blocked: 2, rejected: 3 };
  var list = usersAll_(true).filter(function (u) { return !u.deleted; }).map(adminUserView_);
  list.sort(function (a, b) {
    return (order[a.status] - order[b.status]) || String(a.name).localeCompare(String(b.name));
  });
  return { users: list };
}

/** {userId, status: 'active' | 'blocked' | 'rejected'} */
function actionAdminSetStatus_(args, ctx) {
  var admin = requireAdmin_(ctx);
  if (USER_STATUSES.indexOf(args.status) === -1) throw apiError_('invalid_input', 'Unknown status.');
  var user = typeof args.userId === 'string' ? userById_(args.userId, true) : null;
  if (!user) throw apiError_('not_found', 'User not found.');
  if (user.id === admin.id || user.role === 'admin') throw apiError_('forbidden', 'Admin accounts cannot be changed here.');
  if (user.status === args.status) return { status: user.status, mailed: false };
  return setUserStatus_(user, args.status, admin.id);
}

/**
 * Changes a user's status. First activation sends the welcome email with a sign-in link and code;
 * anything but active ends the user's sessions. Returns {status, mailed, mailError?}.
 */
function setUserStatus_(user, status, actorId) {
  var firstActivation = status === 'active' && !user.approvedAt;
  var res = transact_(function (rev) {
    var now = nowIso_();
    var patch = { id: user.id, rev: rev, status: status, updatedAt: now, updatedBy: actorId };
    if (firstActivation) patch.approvedAt = now;
    return { Users: updateRows_('Users', [patch]) };
  });
  var updated = res.written.Users[0];

  closeApprovalTokens_(user.id);
  if (status !== 'active') revokeSessions_(user.id);

  var out = { status: status, mailed: false, user: adminUserView_(updated) };
  if (firstActivation) {
    try {
      ensureMailQuota_();
      var s = withScriptLock_(function () {
        var tok = newAuthToken_('welcome', { userId: user.id, email: updated.email, withCode: true }, WELCOME_TTL_H * 3600e3);
        appendRows_('AuthTokens', [tok.row]);
        return tok;
      });
      sendWelcomeMail_(updated, s.token, s.code);
      out.mailed = true;
    } catch (e) {
      // Approval stands; the user can still request a sign-in email later.
      console.warn('Welcome email failed: ' + e.message);
      out.mailError = e instanceof ApiError_ ? e.code : 'server_error';
    }
  }
  return out;
}

/** Review links of a decided request stop working. */
function closeApprovalTokens_(userId) {
  withScriptLock_(function () {
    var now = nowIso_();
    var open = readAuthTokens_().filter(function (t) { return t.type === 'approval' && t.userId === userId && !t.usedAt; });
    if (open.length) updateRows_('AuthTokens', open.map(function (t) { return { id: t.id, usedAt: now }; }));
  });
}
