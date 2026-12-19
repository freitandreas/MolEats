import type { Row, SyncData, Tables } from '../types';

/** The device's copy of all public data. */
export interface Replica {
  rev: number;
  epoch: string;
  tables: Tables;
}

export const emptyReplica = (): Replica => ({ rev: 0, epoch: '', tables: {} });

/**
 * Applies a sync answer. Pure: returns a new replica (or the same object if nothing changed).
 * - reset: the answer holds everything → replace.
 * - otherwise: upsert rows by id; tombstones (deleted: true) remove rows.
 */
export function applySync(current: Replica, res: SyncData): Replica {
  if (res.upToDate || !res.tables) {
    return res.rev === current.rev && res.epoch === current.epoch ? current : { ...current, rev: res.rev, epoch: res.epoch };
  }
  if (res.reset) {
    const tables: Tables = {};
    for (const [name, rows] of Object.entries(res.tables)) tables[name] = rows.filter((r) => !r.deleted);
    return { rev: res.rev, epoch: res.epoch, tables };
  }
  const tables: Tables = { ...current.tables };
  for (const [name, changed] of Object.entries(res.tables)) {
    if (!changed.length) continue;
    const byId = new Map<string, Row>((tables[name] ?? []).map((r) => [r.id, r]));
    for (const row of changed) {
      if (row.deleted) byId.delete(row.id);
      else byId.set(row.id, row);
    }
    tables[name] = [...byId.values()];
  }
  return { rev: res.rev, epoch: res.epoch, tables };
}

/**
 * Puts rows the server just returned for a write into the replica right away (the next sync
 * brings them again, which is harmless). Tombstones remove rows.
 */
export function mergeRows(current: Replica, table: string, rows: Row[]): Replica {
  if (!rows.length) return current;
  const byId = new Map<string, Row>((current.tables[table] ?? []).map((r) => [r.id, r]));
  for (const row of rows) {
    if (row.deleted) byId.delete(row.id);
    else byId.set(row.id, { ...byId.get(row.id), ...row });
  }
  return { ...current, tables: { ...current.tables, [table]: [...byId.values()] } };
}
