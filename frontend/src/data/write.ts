import type { Row, WriteResult } from '../types';
import { callApi } from './api';
import { saveReplica } from './local';
import { applyWrite, mergeRows } from './replica';
import { replica } from './store';

/** Random id for a new row; the server derives the row id from it, so a retried request can't create a second row. */
export function newClientId(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

function setReplica(next: typeof replica.value) {
  if (next === replica.value) return;
  replica.value = next;
  void saveReplica(next);
}

/** Calls a write action and puts the changed rows on screen at once. */
export async function write<T extends WriteResult = WriteResult>(action: string, args: object, timeoutMs?: number): Promise<T> {
  const res = await callApi<T>(action, args, timeoutMs);
  if (res && res.tables) setReplica(applyWrite(replica.value, res));
  return res;
}

/**
 * Shows rows before the server confirms them. Returns an undo that restores what was there before
 * (used when the write fails).
 */
export function optimistic(table: string, rows: Row[]): () => void {
  const before = new Map((replica.value.tables[table] ?? []).map((r) => [r.id, r]));
  setReplica(mergeRows(replica.value, table, rows));
  return () => {
    const restore: Row[] = rows.map((r) => before.get(r.id) ?? { id: r.id, deleted: true });
    setReplica(mergeRows(replica.value, table, restore));
  };
}
