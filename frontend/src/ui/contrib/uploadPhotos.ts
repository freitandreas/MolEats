import { ApiError } from '../../data/api';
import { send } from '../../data/outbox';
import { newClientId } from '../../data/write';
import { errorCode, errorText } from '../../errors';
import { t } from '../../i18n';
import { jpegFromFile } from '../imageFile';
import { showNotice } from '../notice';
import { uploading } from '../place/state';

const MAX_FILES = 10;
/** Stop the batch on these; other errors skip only the one picture. */
const FATAL = new Set(['rate_limited', 'forbidden', 'unauthorized', 'not_found', 'network', 'timeout']);

/**
 * Shrinks each picture on the device (longer side 1600 px, metadata dropped) and uploads them one
 * after another; each appears as soon as it is stored.
 */
export async function uploadPhotos(
  files: Blob[],
  target: { targetType: 'place' | 'dish' | 'recipe' | 'comment'; targetId: string },
  opts: { source?: string } = {},
): Promise<number> {
  const targetKey = `${target.targetType}:${target.targetId}`;
  if (uploading.value) {
    showNotice(t('photos.busy'), 'error');
    return 0;
  }
  const list = files.filter((f) => f.type.startsWith('image/') || f.type === '').slice(0, MAX_FILES);
  if (files.length > MAX_FILES) showNotice(t('photos.tooMany', { n: MAX_FILES }), 'error');
  if (!list.length) return 0;
  uploading.value = { targetKey, done: 0, total: list.length };
  let ok = 0;
  let queued = 0;
  let lastError = '';
  try {
    for (const file of list) {
      try {
        const jpeg = await jpegFromFile(file, { maxSide: 1600, quality: 0.82 });
        URL.revokeObjectURL(jpeg.previewUrl);
        const r = await send('photo.add', { ...target, image: jpeg.base64, clientId: newClientId(), source: opts.source }, { kind: 'photo', label: t('outbox.label.photo'), timeoutMs: 90_000 });
        if (r.queued) queued++;
        ok++;
      } catch (e) {
        lastError = e instanceof ApiError ? errorText(e) : t('photos.unreadable');
        if (FATAL.has(errorCode(e))) break;
      } finally {
        uploading.value = { targetKey, done: (uploading.value?.done ?? 0) + 1, total: list.length };
      }
    }
  } finally {
    uploading.value = null;
  }
  if (queued) showNotice((queued === 1 ? t('outbox.queuedPhotos.one') : t('outbox.queuedPhotos', { n: queued })));
  else if (ok === list.length) showNotice(ok === 1 ? t('photos.addedOne') : t('photos.added', { n: ok }));
  else showNotice(`${t('photos.someFailed', { ok, total: list.length })} ${lastError}`, 'error', 7000);
  return ok;
}
