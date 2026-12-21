import { BASE_URL, RESYNC_AFTER_MS } from '../config';
import type { SyncData } from '../types';
import { ApiError, apiConfigured, callApi } from './api';
import { loadReplica, saveReplica } from './local';
import { flushOutbox, loadOutbox, reshowWaiting, startOutbox, waiting } from './outbox';
import { applySync, mergeRows, stripPending } from './replica';
import { endSession, loadSession, sessionToken, updateMe } from './session';
import { dataReady, lastSyncAt, replica, syncError, syncState } from './store';
import type { Row } from '../types';
import { errorText } from '../errors';

let inFlight: Promise<void> | null = null;

/** Pulls changes since the local revision. Safe to call often: concurrent calls share one request. */
export function syncNow(): Promise<void> {
  if (!apiConfigured()) return Promise.resolve();
  inFlight ??= (async () => {
    syncState.value = 'syncing';
    try {
      const { rev, epoch } = replica.value;
      const sentToken = sessionToken();
      const res = await callApi<SyncData>('sync', { since: rev, epoch });
      if (res.me) updateMe(res.me);
      else if (res.session === 'invalid' && sentToken) endSession(sentToken);
      const next = applySync(replica.value, res);
      if (next !== replica.value) {
        replica.value = next;
        void saveReplica(next);
        if (res.reset && waiting.value.length) reshowWaiting();
      }
      lastSyncAt.value = Date.now();
      syncState.value = 'idle';
      syncError.value = '';
    } catch (e) {
      const err = e as ApiError;
      syncState.value = navigator.onLine ? 'error' : 'offline';
      syncError.value = errorText(err);
    } finally {
      dataReady.value = true;
      inFlight = null;
    }
  })();
  return inFlight;
}

/** First visit: the deploy workflow publishes a snapshot of public data next to the app (CDN, fast). */
async function loadSnapshot(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}snapshot.json`, { cache: 'no-cache' });
    if (!res.ok) return false;
    const snap = (await res.json()) as SyncData;
    if (!snap || !snap.tables) return false;
    if (replica.value.epoch) return true; // the API answered first with fresher data
    replica.value = applySync(replica.value, { ...snap, reset: true });
    void saveReplica(replica.value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Startup: show local data immediately, then sync in the background.
 * Called before the first render so the request is already on its way.
 */
export async function startSync(): Promise<void> {
  const [local] = await Promise.all([loadReplica(), loadSession(), loadOutbox()]);
  if (local && local.tables) {
    replica.value = stripPending(local);
    reshowWaiting();
    dataReady.value = true;
  }
  const pending = syncNow();
  if (!dataReady.value) {
    // No local data: race the CDN snapshot against the API; whichever is first fills the screen.
    if (await loadSnapshot()) dataReady.value = true;
  }
  await pending;
  startOutbox();
  if (waiting.value.length) void flushOutbox();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - (lastSyncAt.value ?? 0) > RESYNC_AFTER_MS) void syncNow();
  });
  window.addEventListener('online', () => void syncNow());
}

/** Rows a write just returned go into the replica at once, so the change shows without waiting for a sync. */
export function applyWritten(table: string, rows: Row[]) {
  const next = mergeRows(replica.value, table, rows);
  if (next === replica.value) return;
  replica.value = next;
  void saveReplica(next);
}
