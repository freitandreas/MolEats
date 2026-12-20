import { signal } from '@preact/signals';

/**
 * Settings and status of the sync between the member's own devices (week plan, shopping list, pantry).
 * Small on purpose: it is in the startup bundle; the sync itself (crypto, relay) is a lazy chunk.
 */
export interface DeviceSyncSettings {
  /** Sync with the member's other signed-in devices (end-to-end encrypted). */
  enabled: boolean;
  /**
   * May the server keep encrypted changes in the sheet until an offline device comes online?
   * 'ask': not decided yet (the app asks the first time it matters).
   */
  keep: 'ask' | 'yes' | 'no';
}

const KEY = 'moleats.deviceSync';

function load(): DeviceSyncSettings {
  const base: DeviceSyncSettings = { enabled: true, keep: 'ask' };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v === 'object') {
      if (typeof v.enabled === 'boolean') base.enabled = v.enabled;
      if (v.keep === 'yes' || v.keep === 'no' || v.keep === 'ask') base.keep = v.keep;
    }
  } catch {
    /* defaults */
  }
  return base;
}

export const deviceSync = signal<DeviceSyncSettings>(load());

export function setDeviceSync(change: Partial<DeviceSyncSettings>) {
  deviceSync.value = { ...deviceSync.value, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(deviceSync.value));
  } catch {
    /* memory only */
  }
}

export interface SyncStatus {
  state: 'off' | 'idle' | 'syncing' | 'error';
  /** Other devices that can receive (have a key). */
  peers: number;
  /** Last successful exchange (ms). */
  at?: number;
  error?: string;
}

export const deviceSyncStatus = signal<SyncStatus>({ state: 'off', peers: 0 });
/** The first-time question about keeping changes on the server is open. */
export const keepQuestion = signal(false);
