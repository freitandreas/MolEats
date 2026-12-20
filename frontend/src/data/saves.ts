import { errorText } from '../errors';
import { showNotice } from '../ui/notice';
import { callApi } from './api';
import { me, updateMe } from './session';

/** Saves or unsaves an item for later. Shown at once; undone if the server refuses. */
export async function setSaved(targetType: 'place' | 'recipe', targetId: string, saved: boolean): Promise<void> {
  const m = me.value;
  if (!m) return;
  const key = `${targetType}:${targetId}`;
  const before = m.saved ?? [];
  updateMe({ ...m, saved: saved ? [key, ...before.filter((k) => k !== key)] : before.filter((k) => k !== key) });
  try {
    const res = await callApi<{ saved: string[] }>('save.set', { targetType, targetId, saved });
    const cur = me.value;
    if (cur) updateMe({ ...cur, saved: res.saved });
  } catch (e) {
    const cur = me.value;
    if (cur) updateMe({ ...cur, saved: before });
    showNotice(errorText(e), 'error');
  }
}
