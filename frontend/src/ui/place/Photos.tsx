import { useEffect, useRef, useState } from 'preact/hooks';
import { me } from '../../data/session';
import { userById } from '../../data/store';
import { write } from '../../data/write';
import { photoUrl } from '../../domain/photos';
import { errorText } from '../../errors';
import { formatDate, t } from '../../i18n';
import type { Photo } from '../../types';
import { safeUrl } from '../common';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { uploading } from './state';

/** Thumbnails; tapping one opens the viewer over all photos in `photos`. */
export function PhotoGrid({ photos, uploadKey, size = 'md' }: { photos: Photo[]; uploadKey?: string; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState<number | null>(null);
  const up = uploading.value;
  const pending = up && uploadKey && up.targetKey === uploadKey ? up.total - up.done : 0;
  if (!photos.length && !pending) return null;
  const px = size === 'sm' ? 72 : 112;
  return (
    <>
      <ul class={`photo-grid photo-grid-${size}`}>
        {photos.map((p, i) => (
          <li key={p.id}>
            <button type="button" class="photo-thumb" onClick={() => setOpen(i)} aria-label={t('photos.open', { n: i + 1 })}>
              <img src={photoUrl(p, px * 2) ?? ''} alt="" width={px} height={px} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
            </button>
          </li>
        ))}
        {Array.from({ length: pending }, (_, i) => (
          <li key={`up${i}`}>
            <span class="photo-thumb photo-pending" aria-label={t('photos.uploading')}>
              <span class="spinner" aria-hidden="true" />
            </span>
          </li>
        ))}
      </ul>
      {open !== null && photos[open] && <Viewer photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}

function Viewer({ photos, index, onIndex, onClose }: { photos: Photo[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const p = photos[index];
  const author = p.createdBy ? userById.value.get(p.createdBy) : undefined;
  const m = me.value;
  const canDelete = !!m && (m.role === 'admin' || m.id === p.createdBy);
  const source = safeUrl(p.source);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' && index < photos.length - 1) onIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, photos.length]);

  async function remove() {
    if (!confirm(t('photos.deleteConfirm'))) return;
    setBusy(true);
    try {
      await write('photo.delete', { id: p.id });
      onClose();
    } catch (e) {
      showNotice(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} class="viewer" aria-label={t('photos.viewer')} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <img src={photoUrl(p, 1600) ?? ''} alt="" referrerpolicy="no-referrer" />
      <div class="viewer-bar">
        <span>
          {author?.name ?? ''} · {formatDate(p.createdAt)} · {index + 1}/{photos.length}
          {source && (
            <>
              {' · '}
              <a href={source} target="_blank" rel="noopener noreferrer">
                {t('photos.source', { host: new URL(source).hostname.replace(/^www\./, '') })}
              </a>
            </>
          )}
        </span>
        <span class="viewer-actions">
          {canDelete && (
            <button type="button" class="icon-btn" disabled={busy} onClick={() => void remove()} aria-label={t('photos.delete')}>
              <Icon name="trash" />
            </button>
          )}
          <button type="button" class="icon-btn" disabled={index === 0} onClick={() => onIndex(index - 1)} aria-label={t('photos.prev')}>
            <Icon name="back" />
          </button>
          <button type="button" class="icon-btn flip" disabled={index === photos.length - 1} onClick={() => onIndex(index + 1)} aria-label={t('photos.next')}>
            <Icon name="back" />
          </button>
          <button type="button" class="icon-btn" onClick={onClose} aria-label={t('common.close')}>
            <Icon name="close" />
          </button>
        </span>
      </div>
    </dialog>
  );
}
