/**
 * MolEats backend – sync.
 *
 * The device sends the revision and epoch it has. Fast path: nothing changed → answer without
 * touching the sheet or the cache. Otherwise rows with rev > since are taken from the cached
 * snapshot. A different epoch (rows removed by hand) or since = 0 means "replace everything".
 */
function actionSync_(args) {
  var since = Math.max(0, Math.floor(Number(args.since) || 0));
  var epoch = typeof args.epoch === 'string' ? args.epoch : '';
  var state = getState_();

  var reset = since === 0 || epoch !== state.epoch || since > state.rev;
  if (!reset && since === state.rev) return { rev: state.rev, epoch: state.epoch, upToDate: true };

  var snap = loadSnapshot_(state);
  var tables = {};
  Object.keys(snap.tables).forEach(function (t) {
    tables[t] = snap.tables[t].filter(function (r) {
      return reset ? !r.deleted : (Number(r.rev) || 0) > since;
    });
  });
  return { rev: snap.rev, epoch: snap.epoch, reset: reset, tables: tables };
}
