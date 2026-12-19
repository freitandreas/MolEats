/**
 * MolEats backend – sync.
 *
 * The device sends the revision and epoch it has. Fast path: nothing changed → answer without
 * touching the sheet or the cache. Otherwise rows with rev > since are taken from the cached
 * snapshot. A different epoch (rows removed by hand) or since = 0 means "replace everything".
 * With a session token the answer also carries `me` (or session: 'invalid').
 */
function actionSync_(args, ctx) {
  var since = Math.max(0, Math.floor(Number(args.since) || 0));
  var epoch = typeof args.epoch === 'string' ? args.epoch : '';
  var state = getState_();
  var out;

  var reset = since === 0 || epoch !== state.epoch || since > state.rev;
  if (!reset && since === state.rev) {
    out = { rev: state.rev, epoch: state.epoch, upToDate: true };
  } else {
    var snap = loadSnapshot_(state);
    var tables = {};
    Object.keys(snap.tables).forEach(function (t) {
      tables[t] = snap.tables[t].filter(function (r) {
        return reset ? !r.deleted : (Number(r.rev) || 0) > since;
      });
    });
    out = { rev: snap.rev, epoch: snap.epoch, reset: reset, tables: tables };
  }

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
