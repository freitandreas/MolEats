// Phase 1 checks: seed import, sync, snapshot cache, tombstones, request validation.
import { createGas, assert } from './gas-mock.mjs';
import vm from 'node:vm';

const { ctx, tabs, props, cache, stats, post } = createGas();
vm.runInContext('ensureAdminUser_(); importSeedPlaces_();', ctx);
assert(tabs.Places.length === 27, 'seed imported 26 places');
assert(props.get('REV') === '2', 'two transactions → REV 2');
vm.runInContext('importSeedPlaces_();', ctx);
assert(tabs.Places.length === 27, 'seed import is idempotent');

let r = post({ action: 'sync', args: { since: 0, epoch: '' } });
assert(r.ok && r.data.reset && r.data.tables.Places.length === 26, 'full sync returns 26 places');
assert(r.data.tables.Users.length === 1 && !('email' in r.data.tables.Users[0]), 'users are public projection (no email)');
assert(!('AuthTokens' in r.data.tables), 'private tables never synced');
const p0 = r.data.tables.Places.find((p) => p.id === 'tofu-und-chili');
assert(Array.isArray(p0.cuisines) && p0.dietEstimate.vegan === 4 && p0.note.de === 'Handgemachte Nudeln', 'JSON columns parsed');
const rev = r.data.rev, epoch = r.data.epoch;

const reads = stats.sheetReads;
r = post({ action: 'sync', args: { since: rev, epoch } });
assert(r.data.upToDate && stats.sheetReads === reads, 'up-to-date fast path does not read the sheet');

r = post({ action: 'sync', args: { since: 1, epoch } });
assert(!r.data.reset && r.data.tables.Places.length === 26 && r.data.tables.Users.length === 0 && stats.sheetReads === reads, 'delta from rev 1 served from cache');

// A write through transact_ patches the cache: rename + a formula-looking text stays text.
vm.runInContext(`transact_(function (rev) {
  var rows = updateRows_('Places', [{ id: 'tofu-und-chili', rev: rev, name: '=IMPORTXML("http://x")' }]);
  return { Places: rows };
});`, ctx);
const readsAfterWrite = stats.sheetReads; // the write itself reads the tab to find the row
r = post({ action: 'sync', args: { since: rev, epoch } });
assert(r.data.tables.Places.length === 1 && r.data.tables.Places[0].name.startsWith('=IMPORTXML') && stats.sheetReads === readsAfterWrite, 'delta after write comes from patched cache');
const nameCol = tabs.Places[0].indexOf('name');
assert(tabs.Places.some((row) => row[nameCol] === '=IMPORTXML("http://x")'), 'formula-like text written RAW (as text)');

// Soft delete → tombstone in deltas, absent in full sync.
vm.runInContext(`transact_(function (rev) { return { Places: updateRows_('Places', [{ id: 'seoul', rev: rev, deleted: true }]) }; });`, ctx);
r = post({ action: 'sync', args: { since: rev + 1, epoch } });
assert(r.data.tables.Places.length === 1 && r.data.tables.Places[0].deleted === true && Object.keys(r.data.tables.Places[0]).length === 3, 'delete sends tombstone only');
r = post({ action: 'sync', args: { since: 0, epoch } });
assert(r.data.tables.Places.length === 25, 'full sync omits deleted');

// Cache loss → rebuild from sheet, same result.
cache.clear();
const before = stats.sheetReads;
r = post({ action: 'sync', args: { since: 0, epoch } });
assert(r.data.tables.Places.length === 25 && stats.sheetReads === before + 1, 'cold cache rebuilds with one batchGet');

// Epoch change → reset.
r = post({ action: 'sync', args: { since: 3, epoch: 'old' } });
assert(r.data.reset && r.data.tables.Places.length === 25, 'unknown epoch → full reset');

// Bad requests.
assert(post('nonsense').error.code === 'bad_request', 'malformed body rejected');
assert(post({ action: 'constructor' }).error.code === 'unknown_action', 'prototype keys are not actions');
assert(post({ action: 'ping' }).data.pong === true, 'ping works');
assert(post('x'.repeat(2.1 * 1024 * 1024)).error.code === 'too_large', 'oversized body rejected');
assert(ctx.hashSecret_('abc') === ctx.hashSecret_('abc') && ctx.hashSecret_('abc') !== ctx.hashSecret_('abd'), 'hashSecret_ deterministic');
console.log('\nAll backend checks passed. Snapshot JSON size:', JSON.stringify(post({ action: 'sync', args: { since: 0 } }).data).length, 'chars');
