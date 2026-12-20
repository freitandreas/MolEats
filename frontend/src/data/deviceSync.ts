import { effect, signal } from '@preact/signals';
import { kitchenHash } from '../domain/kitchen';
import { errorText } from '../errors';
import { ApiError, apiConfigured, callApi } from './api';
import { deviceSync, deviceSyncStatus, keepQuestion } from './deviceSettings';
import { kitchen, mergeRemote } from './kitchen';
import { loadKey, saveKey } from './local';
import { me, sessionToken } from './session';
import { guessDeviceName, openFrom, sealFor, toB64u, type Keys } from './sealing';

/**
 * End-to-end encrypted sync of the kitchen (pantry, week plan, shopping list) between the member's
 * own devices, through the server's relay (see backend Devices.js).
 *
 * - Each device has an ECDH P-256 key pair. The private key is created non-extractable and stays in
 *   this browser's IndexedDB; the public key is registered with the device's session.
 * - A message for device B: ECDH(my private key, B's public key) → HKDF-SHA-256 (bound to both session
 *   ids) → AES-256-GCM with a random IV and "from>to" as associated data, over the gzipped state.
 * - Messages carry the whole state; merging is "newest entry wins", so order and repeats don't matter.
 *   A device sends when another device doesn't have its current state yet (fingerprint per device).
 */

export interface DeviceView {
  id: string;
  name: string;
  createdAt: string;
  lastSeen: string;
  online: boolean;
  key?: string;
  current?: true;
}

interface Delivery {
  hash: string;
  at: number;
  /** Kept on the server until fetched (or the other device confirmed it by sending the same state). */
  sure: boolean;
}

interface SyncState {
  sid: string;
  registered: string;
  sentTo: Record<string, Delivery>;
  since: Record<string, number>;
}

const STATE_KEY = 'moleats.deviceSync.state';
const POLL_MS = 60_000;
const IDLE_POLL_MS = 10 * 60_000;
const RESEND_MS = 5 * 3600_000; // the server's memory keeps messages 6 h
const MAX_CHARS = 90_000;

export const devices = signal<DeviceView[] | null>(null);

const sessionId = () => sessionToken().split('.')[0] ?? '';

function loadState(): SyncState {
  try {
    const v = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null');
    if (v && typeof v.sid === 'string') return { registered: '', sentTo: {}, since: {}, ...v };
  } catch {
    /* fresh */
  }
  return { sid: '', registered: '', sentTo: {}, since: {} };
}
let state = loadState();
function saveState() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    /* memory only */
  }
}

/* ---------- this device's keys ---------- */

let keysPromise: Promise<Keys> | null = null;

/** This device's key pair (created once; the private key can't be read out, not even by the app). */
export function deviceKeys(): Promise<Keys> {
  keysPromise ??= (async () => {
    const stored = await loadKey<Keys>('deviceKeys');
    if (stored?.priv && typeof stored.pub === 'string') return stored;
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const pub = toB64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    const keys = { priv: pair.privateKey, pub };
    await saveKey('deviceKeys', keys);
    return keys;
  })();
  return keysPromise;
}

/* ---------- the exchange ---------- */

interface RelayResult {
  messages: { from: string; data: string; at: number }[];
  sent: { to: string; status: 'cached' | 'kept' | 'too_large' | 'unknown' }[];
  devices: DeviceView[];
}

let running: Promise<void> | null = null;
let again = false;
let asked = false;

/** One exchange with the server now (or right after the running one). */
export function syncDevices(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = exchange()
    .catch(() => {})
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        void syncDevices();
      }
    });
  return running;
}

/** Device list (and key registration) without sending anything, for the settings page. */
export async function refreshDevices(): Promise<DeviceView[]> {
  const res = await callApi<{ devices: DeviceView[] }>('device.list');
  devices.value = res.devices;
  return res.devices;
}

async function exchange(): Promise<void> {
  const sid = sessionId();
  if (!deviceSync.value.enabled || !me.value || !sid || !apiConfigured()) {
    deviceSyncStatus.value = { state: 'off', peers: 0 };
    return;
  }
  if (state.sid !== sid) {
    state = { sid, registered: '', sentTo: {}, since: {} };
    saveState();
  }
  deviceSyncStatus.value = { ...deviceSyncStatus.value, state: 'syncing' };
  try {
    const keys = await deviceKeys();
    const current = devices.value?.find((d) => d.current);
    if (state.registered !== keys.pub || (current && current.key !== keys.pub)) {
      const res = await callApi<{ devices: DeviceView[] }>('device.update', { key: keys.pub, ...(current?.name ? {} : { name: guessDeviceName() }) });
      devices.value = res.devices;
      state.registered = keys.pub;
      saveState();
    }

    const data = kitchen.value;
    const hash = kitchenHash(data);
    const now = Date.now();
    const keep = deviceSync.value.keep === 'yes';
    const send: { to: string; data: string; keep?: true }[] = [];
    const hashes: Record<string, string> = {};
    for (const d of devices.value ?? []) {
      if (d.current || !d.key) continue;
      const last = state.sentTo[d.id];
      const seenSince = last ? Date.parse(d.lastSeen) > last.at : false;
      const stale = !!last && !last.sure && !seenSince && now - last.at > RESEND_MS;
      const wantKeep = keep && !d.online;
      const upgrade = !!last && last.hash === hash && !last.sure && !seenSince && wantKeep;
      if (last && last.hash === hash && !stale && !upgrade) continue;
      if (!d.online && deviceSync.value.keep === 'ask' && !asked) {
        asked = true; // once per app start: the answer can also be given in the settings
        keepQuestion.value = true;
      }
      const msg = await sealFor(data, keys, sid, d.id, d.key);
      if (msg.length > MAX_CHARS) throw new ApiError('too_large', 'too much data');
      send.push({ to: d.id, data: msg, ...(wantKeep ? { keep: true as const } : {}) });
      hashes[d.id] = hash;
    }

    const res = await callApi<RelayResult>('relay.sync', { ...(send.length ? { send } : {}), since: state.since });
    devices.value = res.devices;
    for (const s of res.sent) {
      if (s.status === 'unknown') delete state.sentTo[s.to];
      else state.sentTo[s.to] = { hash: hashes[s.to], at: Date.now(), sure: s.status === 'kept' };
    }
    const byId = new Map(res.devices.map((d) => [d.id, d]));
    for (const m of res.messages) {
      const from = byId.get(m.from);
      state.since[m.from] = Math.max(state.since[m.from] ?? 0, m.at);
      if (!from?.key) continue;
      try {
        const theirs = await openFrom(m.data, keys, m.from, sid, from.key);
        mergeRemote(theirs);
        if (kitchenHash(kitchen.value) === kitchenHash(theirs)) state.sentTo[m.from] = { hash: kitchenHash(kitchen.value), at: Date.now(), sure: true };
        else again = true; // they lack something we have: answer with our state
      } catch {
        /* not for us (e.g. a key changed): skip it */
      }
    }
    // Forget devices that are gone.
    for (const id of Object.keys(state.sentTo)) if (!byId.has(id)) delete state.sentTo[id];
    for (const id of Object.keys(state.since)) if (!byId.has(id)) delete state.since[id];
    saveState();
    deviceSyncStatus.value = { state: 'idle', peers: res.devices.filter((d) => !d.current && d.key).length, at: Date.now() };
  } catch (e) {
    deviceSyncStatus.value = { ...deviceSyncStatus.value, state: 'error', error: errorText(e) };
    throw e;
  }
}

/* ---------- running in the background ---------- */

let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let changeTimer: ReturnType<typeof setTimeout> | undefined;

function schedule() {
  clearTimeout(timer);
  if (document.visibilityState !== 'visible' || !deviceSync.value.enabled || !me.value) return;
  const peers = deviceSyncStatus.value.peers;
  timer = setTimeout(() => void syncDevices().finally(schedule), peers ? POLL_MS : IDLE_POLL_MS);
}

/** Starts the background sync (idempotent): now, on changes, when the app comes back, and every minute while open. */
export function startDeviceSync() {
  if (started) return;
  started = true;
  let lastHash = kitchenHash(kitchen.value);
  effect(() => {
    const h = kitchenHash(kitchen.value);
    if (h === lastHash) return;
    lastHash = h;
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => void syncDevices(), 1500);
  });
  effect(() => {
    // signing in/out or switching the setting
    const deps = [me.value?.id, deviceSync.value.enabled, deviceSync.value.keep];
    void deps;
    void syncDevices().finally(schedule);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncDevices().finally(schedule);
    else clearTimeout(timer);
  });
}

/** Sync switched off: other devices stop sending here (they only send to devices with a key). */
export async function stopDeviceSync(): Promise<void> {
  const res = await callApi<{ devices: DeviceView[] }>('device.update', { key: null });
  devices.value = res.devices;
  state = { ...state, registered: '', sentTo: {}, since: {} };
  saveState();
  deviceSyncStatus.value = { state: 'off', peers: 0 };
}

/** Signs out another device of this member. */
export async function signOutDevice(id: string): Promise<void> {
  const res = await callApi<{ devices: DeviceView[] }>('device.signOut', { id });
  devices.value = res.devices;
}

export async function renameDevice(id: string, name: string): Promise<void> {
  const res = await callApi<{ devices: DeviceView[] }>('device.update', { id, name });
  devices.value = res.devices;
}
