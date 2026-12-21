/**
 * MolEats backend – sync.
 *
 * The device sends the revision and epoch it has. Fast path: nothing changed → answer without
 * touching the sheet or the cache. Otherwise rows with rev > since are taken from the cached
 * snapshot. A different epoch (rows removed by hand) or since = 0 means "replace everything".
 * With a session token the answer also carries `me` (or session: 'invalid').
 */
function actionSync_(args, ctx) {
  var out = syncScope_(args, 'main');

  // Signed-in devices also learn about their own account (name, role, or that the session ended).
  if (ctx && ctx.token) {
    try {
      var user = currentUser_(ctx);
      if (user && user.status === 'active') out.me = meView_(user);
      else out.session = 'invalid';
    } catch (e) {
      console.warn('Session check during sync failed: ' + e.message); // say nothing rather than sign the device out
    }
  }
  return out;
}

/** Changes of a scope since the device's revision (or everything, see actionSync_). Rows leave as public rows. */
function syncScope_(args, scope) {
  var since = Math.max(0, Math.floor(Number(args.since) || 0));
  var epoch = typeof args.epoch === 'string' ? args.epoch : '';
  var state = getState_(scope);
  var reset = since === 0 || epoch !== state.epoch || since > state.rev;
  if (!reset && since === state.rev) return { rev: state.rev, epoch: state.epoch, upToDate: true };
  var snap = loadSnapshot_(state, scope);
  var full = SCOPES_[scope].full;
  var tables = {};
  Object.keys(snap.tables).forEach(function (t) {
    var rows = snap.tables[t].filter(function (r) {
      return reset ? !r.deleted : (Number(r.rev) || 0) > since;
    });
    tables[t] = full ? rows.map(function (r) { return publicRow_(t, r); }) : rows;
  });
  return { rev: snap.rev, epoch: snap.epoch, reset: reset, tables: tables };
}
