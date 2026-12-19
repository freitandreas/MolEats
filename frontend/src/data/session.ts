import { computed, signal } from '@preact/signals';
import type { MessageKey } from '../i18n/en';
import type { Me } from '../types';
import { setSessionHooks } from './api';
import { loadKey, saveKey } from './local';

/**
 * The device's session: an opaque token from the server plus the account it belongs to.
 * Kept in IndexedDB so the installed app stays signed in; other open tabs follow via BroadcastChannel.
 */
interface Stored {
  token: string;
  me: Me;
}

const KEY = 'session';
const session = signal<Stored | null>(null);

export const me = computed(() => session.value?.me ?? null);
export const isAdmin = computed(() => me.value?.role === 'admin');
/** The member's saved items ("place:<id>"). */
export const savedSet = computed(() => new Set(me.value?.saved ?? []));
/** Set when the server ended the session (expired, signed out elsewhere, blocked) – the app tells the user once. */
export const sessionEnded = signal(false);

const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('moleats-session') : null;
channel?.addEventListener('message', () => void loadSession());

export async function loadSession(): Promise<void> {
  const stored = await loadKey<Stored>(KEY);
  session.value = stored && typeof stored.token === 'string' && stored.me?.id ? stored : null;
}

function store(next: Stored | null) {
  session.value = next;
  void saveKey(KEY, next).then(() => channel?.postMessage('changed'));
}

export function startSession(token: string, account: Me) {
  sessionEnded.value = false;
  store({ token, me: account });
}

/** Newer account data from the server (sync or a profile change). */
export function updateMe(account: Me) {
  const cur = session.value;
  if (!cur || cur.me.id !== account.id) return;
  if (JSON.stringify(cur.me) === JSON.stringify(account)) return;
  store({ token: cur.token, me: account });
}

export const sessionToken = () => session.value?.token ?? '';

/** Signs the device out locally. With `rejectedToken`, only if that is still the current session. */
export function endSession(rejectedToken?: string) {
  if (!session.value) return;
  if (rejectedToken !== undefined && rejectedToken !== session.value.token) return; // a newer sign-in won the race
  store(null);
  if (rejectedToken !== undefined) sessionEnded.value = true;
}

setSessionHooks(sessionToken, (token) => endSession(token));

/* ---------- asking for sign-in where it is needed ---------- */

/** Open request for the sign-in sheet; reason explains why (e.g. "Sign in to rate"). */
export const signInRequest = signal<{ reason?: MessageKey } | null>(null);

/** True if signed in; otherwise opens the sign-in sheet and returns false. */
export function requireSignIn(reason?: MessageKey): boolean {
  if (me.value) return true;
  signInRequest.value = { reason };
  return false;
}
