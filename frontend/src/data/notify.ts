import { computed, effect } from '@preact/signals';
import { errorText } from '../errors';
import { notesFor, type Note } from '../domain/notifications';
import type { NotifySettings } from '../types';
import { showNotice } from '../ui/notice';
import { apiConfigured, callApi } from './api';
import { minute } from './clock';
import { me, updateMe } from './session';
import { comments, menus, places, ratings, recipes } from './store';

/**
 * The notification centre's state. The notes come from data the device already has
 * (domain/notifications.ts); the server keeps only "seen up to" and the email settings, so all the
 * member's devices agree. Marking as seen shows at once and is sent again later if the device was offline.
 */
export const WINDOW_DAYS = 30;
const LOCAL = 'moleats.notifySeen';

/** The member's notes of the last 30 days, newest first. */
export const notes = computed<Note[]>(() => {
  const m = me.value;
  if (!m) return [];
  const since = new Date(minute.value.getTime() - WINDOW_DAYS * 864e5).toISOString();
  return notesFor(m.id, { places: places.value, recipes: recipes.value, menus: menus.value, comments: comments.value, ratings: ratings.value }, since);
});

function localSeen(userId: string): string {
  try {
    const v = JSON.parse(localStorage.getItem(LOCAL) || '{}') as Record<string, string>;
    return typeof v[userId] === 'string' ? v[userId] : '';
  } catch {
    return '';
  }
}

function keepLocal(userId: string, at: string) {
  try {
    localStorage.setItem(LOCAL, JSON.stringify({ [userId]: at }));
  } catch {
    /* private mode: the server copy is enough */
  }
}

/** Newest seen time: the server's, or this device's if it could not tell the server yet. */
export const seenAt = computed(() => {
  const m = me.value;
  if (!m) return '';
  const server = m.notify?.seenAt ?? '';
  const local = localSeen(m.id);
  return local > server ? local : server;
});

export const unreadCount = computed(() => {
  const s = seenAt.value;
  return notes.value.filter((n) => n.at > s).length;
});

let sending = '';
async function tellServer(at: string) {
  if (!apiConfigured() || sending === at) return;
  sending = at;
  try {
    const r = await callApi<{ notify: NotifySettings }>('notify.seen', { at });
    const cur = me.value;
    if (cur) updateMe({ ...cur, notify: r.notify });
  } catch {
    /* offline: sent again on the next sync */
  } finally {
    if (sending === at) sending = '';
  }
}

/** Everything up to the newest note is seen. */
export function markSeen() {
  const m = me.value;
  const newest = notes.value[0]?.at;
  if (!m || !newest || newest <= seenAt.value) return;
  keepLocal(m.id, newest);
  updateMe({ ...m, notify: { ...defaults(), ...m.notify, seenAt: newest } });
  void tellServer(newest);
}

const defaults = (): NotifySettings => ({ personal: 'hourly', news: 'daily', seenAt: '' });
export const settings = computed<NotifySettings>(() => ({ ...defaults(), ...me.value?.notify }));

/** Changes how often emails come. */
export async function setNotify(patch: Partial<Pick<NotifySettings, 'personal' | 'news'>>): Promise<boolean> {
  const m = me.value;
  if (!m) return false;
  try {
    const r = await callApi<{ notify: NotifySettings }>('notify.settings', patch);
    const cur = me.value;
    if (cur) updateMe({ ...cur, notify: r.notify });
    return true;
  } catch (e) {
    showNotice(errorText(e), 'error');
    return false;
  }
}

// A seen time the server missed (offline) is sent once the account comes back from a sync.
effect(() => {
  const m = me.value;
  if (!m) return;
  const local = localSeen(m.id);
  if (local && local > (m.notify?.seenAt ?? '')) void tellServer(local);
});
