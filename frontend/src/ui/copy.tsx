import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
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
