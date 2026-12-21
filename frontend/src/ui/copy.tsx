import { useEffect, useRef, useState } from 'preact/hooks';
import { t, tn } from '../i18n';
import { Icon } from './icons';
import { showNotice } from './notice';

/** Copies to the clipboard; falls back to the old selection method where the Clipboard API is missing. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      /* not supported */
    }
    ta.remove();
    return ok;
  }
}

export function CopyButton({ text, label: text_, primary }: { text: string; label: string; primary?: boolean }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 2500);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <button
      type="button"
      class={`btn${primary ? ' btn-primary' : ''}`}
      onClick={() =>
        void copyText(text).then((ok) => (ok ? setDone(true) : showNotice(t('menu.copyFailed'), 'error')))
      }
    >
      <Icon name={done ? 'check' : 'copy'} /> {done ? t('menu.copied') : text_}
    </button>
  );
}

const MAX_SHARED_PHOTOS = 10;
const canShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function';
const canShareFiles = () => {
  try {
    return canShare() && !!navigator.canShare?.({ files: [new File([''], 'photo.jpg', { type: 'image/jpeg' })] });
  } catch {
    return false;
  }
};

/**
 * Hands a prompt to the assistant app through the system share menu, with photos if the member
 * picked some (menus, receipts, recipes). The prompt is copied as well: some apps drop shared text.
 * Nothing is shown where the device cannot share.
 */
export function ShareButton({ text, photos }: { text: string; photos?: boolean }) {
  const [files, setFiles] = useState<File[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  if (!canShare()) return null;
  const withPhotos = photos && canShareFiles();

  async function share() {
    await copyText(text);
    try {
      await navigator.share(files.length ? { text, files } : { text });
      setFiles([]);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return; // closed the share menu
      showNotice(t('share.failed'), 'error');
    }
  }

  return (
    <>
      <button type="button" class="btn share-btn" onClick={() => void share()}>
        <Icon name="share" /> {files.length ? tn('share.withPhotos', files.length) : t('share.button')}
      </button>
      {withPhotos && (
        <>
          <button type="button" class="btn btn-ghost" onClick={() => (files.length ? setFiles([]) : picker.current?.click())}>
            <Icon name={files.length ? 'close' : 'camera'} /> {files.length ? t('share.clearPhotos') : t('share.addPhotos')}
          </button>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const picked = [...(e.currentTarget.files ?? [])].filter((f) => f.type.startsWith('image/')).slice(0, MAX_SHARED_PHOTOS);
              e.currentTarget.value = '';
              setFiles(picked);
            }}
          />
        </>
      )}
    </>
  );
}
