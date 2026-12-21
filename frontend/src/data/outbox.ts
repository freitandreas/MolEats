import { computed, effect, signal } from '@preact/signals';
import type { Row, WriteResult } from '../types';
import { ApiError, apiConfigured, callApi } from './api';
import { loadKey, saveKey, saveReplica } from './local';
import { applyWrite, mergeRows } from './replica';
import { me, updateMe } from './session';
import { replica } from './store';

/**
 * Offline write queue. A change made without a connection (or when the request times out) is kept on
 * the device and sent when the connection is back – in order, so a comment goes before its photos.
 * Its rows stay on screen meanwhile (marked as waiting), also after the app was closed.
 *
 * Only actions the server deduplicates are queued (they carry a clientId, or set a value): sending one
 * twice changes nothing. Adding a restaurant or a recipe needs a connection (what follows uses the new
 * id), and so do receipts (their draft stays on the device anyway). A change the server refuses later (deleted in the meantime, conflict, limit)
 * is undone on screen and listed as "couldn't send" with the reason, so nothing is lost silently.
 */
export const QUEUEABLE = new Set(['rating.set', 'rating.delete', 'comment.create', 'comment.update', 'comment.delete', 'photo.add', 'save.set', 'place.update', 'feedback.send']);

export type OutboxKind = 'rating' | 'comment' | 'photo' | 'save' | 'place' | 'feedback';

export interface OutboxItem {
  id: string;
  userId: string;
  action: string;
  args: Record<string, unknown>;
  kind: OutboxKind;
  /** What it is, in the language it was made in ("Comment: Great soup…"). */
  label: string;
  /** Rows shown before sending, and what was there before them (to undo a refused change). */
  shown?: { table: string; rows: Row[]; before: Row[] }[];
  /** Text worth keeping when the change is refused (a comment, feedback). */
  text?: string;
  createdAt: number;
  tries: number;
  /** Set when the server refused it: the error code. */
  failed?: string;
}

const KEY = 'outbox';
export const outbox = signal<OutboxItem[]>([]);
/** Waiting changes of the signed-in member (not the refused ones). */
export const waiting = computed(() => outbox.value.filter((i) => !i.failed && i.userId === me.value?.id));
export const refused = computed(() => outbox.value.filter((i) => i.failed && i.userId === me.value?.id));
export const sending = signal(false);
/** Rows on screen that wait for a connection (the UI marks them). */
export const waitingRowIds = computed(() => new Set(waiting.value.flatMap((i) => (i.shown ?? []).flatMap((s) => s.rows.map((r) => r.id)))));

let loaded: Promise<void> | null = null;
export function loadOutbox(): Promise<void> {
  loaded ??= loadKey<OutboxItem[]>(KEY).then((list) => {
    outbox.value = Array.isArray(list) ? list : [];
  });
  return loaded;
}

function store(next: OutboxItem[]) {
  outbox.value = next;
  void saveKey(KEY, next.length ? next : null);
}

function setReplica(next: typeof replica.value) {
  if (next === replica.value) return;
  replica.value = next;
  void saveReplica(next);
}

/** Network trouble rather than a refusal: worth trying again later. */
export const isOffline = (e: unknown) => e instanceof ApiError && (e.code === 'network' || e.code === 'timeout');

/** Shows rows before the server has them; returns what to keep for undoing. */
export function showRows(table: string, rows: Row[]): { table: string; rows: Row[]; before: Row[] } {
  const byId = new Map((replica.value.tables[table] ?? []).map((r) => [r.id, r]));
  const before = rows.map((r) => byId.get(r.id) ?? { id: r.id, deleted: true });
  setReplica(mergeRows(replica.value, table, rows.map((r) => (r.deleted ? r : ({ ...r, pending: true } as Row)))));
  return { table, rows, before };
}

function undoShown(item: OutboxItem) {
  for (const s of item.shown ?? []) setReplica(mergeRows(replica.value, s.table, s.before));
}

/** After a restart: the waiting changes appear again (stripPending removed them with the other ghosts). */
export function reshowWaiting() {
  let next = replica.value;
  for (const item of waiting.value) {
    for (const s of item.shown ?? []) next = mergeRows(next, s.table, s.rows.map((r) => (r.deleted ? r : ({ ...r, pending: true } as Row))));
  }
  setReplica(next);
}

function applyResult(item: OutboxItem, res: unknown) {
  const r = res as WriteResult & { saved?: string[] };
  if (r && r.tables) setReplica(applyWrite(replica.value, r));
  if (item.action === 'save.set' && Array.isArray(r?.saved)) {
    const cur = me.value;
    if (cur) updateMe({ ...cur, saved: r.saved });
  }
}

export type Sent<T> = { queued: false; result: T } | { queued: true };

export interface SendOptions {
  kind: OutboxKind;
  label: string;
  /** Rows to show at once (also while waiting). */
  show?: { table: string; rows: Row[] }[];
  text?: string;
  timeoutMs?: number;
}

/**
 * Sends a change, or queues it when there is no connection. Rows in `show` appear at once and stay
 * while the change waits; if the server refuses it right away they are undone and the error is thrown.
 */
export async function send<T = WriteResult>(action: string, args: Record<string, unknown>, opts: SendOptions): Promise<Sent<T>> {
  await loadOutbox();
  const m = me.value;
  const shown = (opts.show ?? []).map((s) => showRows(s.table, s.rows));
  const queue = (behindOthers: boolean): Sent<T> => {
    const item: OutboxItem = {
      id: crypto.randomUUID(),
      userId: m!.id,
      action,
      args,
      kind: opts.kind,
      label: opts.label,
      shown,
      text: opts.text,
      createdAt: Date.now(),
      tries: 0,
    };
    store([...outbox.value, item]);
    if (behindOthers && navigator.onLine) void flushOutbox();
    else scheduleRetry();
    return { queued: true };
  };
  // Behind other waiting changes (order matters), or straight away when the device knows it is offline.
  if (m && QUEUEABLE.has(action) && (waiting.value.length > 0 || !navigator.onLine)) return queue(waiting.value.length > 0);
  try {
    const result = await callApi<T>(action, args, opts.timeoutMs);
    applyResult({ action } as OutboxItem, result);
    return { queued: false, result };
  } catch (e) {
    if (m && QUEUEABLE.has(action) && isOffline(e)) return queue(false);
    for (const s of shown) setReplica(mergeRows(replica.value, s.table, s.before));
    throw e;
  }
}

let flushing: Promise<void> | null = null;

/** Sends waiting changes in order. Stops at the first network problem (and tries again later). */
export function flushOutbox(): Promise<void> {
  if (!apiConfigured()) return Promise.resolve();
  flushing ??= (async () => {
    await loadOutbox();
    const run = async () => {
      sending.value = true;
      try {
        for (;;) {
          const m = me.value;
          if (!m) return;
          const item = outbox.value.find((i) => !i.failed && i.userId === m.id);
          if (!item) return;
          try {
            const res = await callApi(item.action, item.args, item.action === 'photo.add' ? 90_000 : undefined);
            applyResult(item, res);
            store(outbox.value.filter((i) => i.id !== item.id));
          } catch (e) {
            if (isOffline(e) || (e instanceof ApiError && (e.code === 'busy' || e.code === 'unauthorized'))) {
              store(outbox.value.map((i) => (i.id === item.id ? { ...i, tries: i.tries + 1 } : i)));
              return;
            }
            undoShown(item);
            const code = e instanceof ApiError ? e.code : 'generic';
            store(outbox.value.map((i) => (i.id === item.id ? { ...i, failed: code, shown: undefined, args: keepArgs(i) } : i)));
          }
        }
      } finally {
        sending.value = false;
      }
    };
    const locks = (navigator as Navigator & { locks?: { request: (n: string, o: object, f: () => Promise<void>) => Promise<void> } }).locks;
    // One tab sends at a time (two would be harmless, but slower).
    if (locks) await locks.request('moleats-outbox', { ifAvailable: true }, run);
    else await run();
  })().finally(() => {
    flushing = null;
    if (waiting.value.length) scheduleRetry();
  });
  return flushing;
}

/** A refused change keeps no photo data (only its label and text). */
function keepArgs(i: OutboxItem): Record<string, unknown> {
  return i.action === 'photo.add' ? {} : i.args;
}

let timer: ReturnType<typeof setTimeout> | null = null;
function scheduleRetry() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    if (navigator.onLine && waiting.value.length) void flushOutbox();
  }, 30_000);
}

/** Sends a waiting change again right now (from the list). */
export const retryNow = () => flushOutbox();

/** Removes a change from the list (waiting ones are undone on screen). */
export function discard(id: string) {
  const item = outbox.value.find((i) => i.id === id);
  if (!item) return;
  if (!item.failed) undoShown(item);
  store(outbox.value.filter((i) => i.id !== id));
}

/** Signing out: waiting changes of this member don't stay on the device. */
export function clearOutbox() {
  for (const i of waiting.value) undoShown(i);
  store([]);
}

/** Starts sending when the connection comes back and when the app is opened again. */
export function startOutbox() {
  window.addEventListener('online', () => void flushOutbox());
  // Signing in again (a session that ended while offline) sends what waited.
  effect(() => {
    if (me.value && waiting.peek().length) void flushOutbox();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && waiting.value.length) void flushOutbox();
  });
}
