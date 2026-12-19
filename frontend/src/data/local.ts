import { openDB, type IDBPDatabase } from 'idb';
import type { Replica } from './replica';

/** IndexedDB key-value store for the replica (and later the outbox and session). */
const DB_NAME = 'moleats';
const STORE = 'kv';

let dbPromise: Promise<IDBPDatabase> | null = null;
function db() {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore(STORE);
    },
  });
  return dbPromise;
}

export async function loadReplica(): Promise<Replica | null> {
  try {
    return ((await (await db()).get(STORE, 'replica')) as Replica | undefined) ?? null;
  } catch {
    return null; // private mode or storage blocked: run from memory
  }
}

export async function saveReplica(replica: Replica): Promise<void> {
  try {
    await (await db()).put(STORE, replica, 'replica');
  } catch {
    /* ignore: the app keeps working from memory */
  }
}
