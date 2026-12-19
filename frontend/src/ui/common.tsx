import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { formatNumber, t } from '../i18n';
import { Icon } from './icons';

/** 1–5 stars with partial fill; the number is also given as text for screen readers. */
export function Stars({ value, size = 'md' }: { value: number; size?: 'sm' | 'md' }) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span class={`stars stars-${size}`} role="img" aria-label={`${formatNumber(value)} / 5`}>
      <span class="stars-bg" aria-hidden="true">★★★★★</span>
      <span class="stars-fg" aria-hidden="true" style={{ width: `${pct}%` }}>
        ★★★★★
      </span>
    </span>
  );
}

/** Colour class for a 1–5 score (rounded); s0 = no score. */
export const scoreClass = (score: number | null) => `s${score === null ? 0 : Math.min(5, Math.max(1, Math.round(score)))}`;

export function Chip(props: { active?: boolean; onClick?: () => void; children: ComponentChildren; small?: boolean }) {
  if (!props.onClick) return <span class={`chip${props.small ? ' chip-sm' : ''}`}>{props.children}</span>;
  return (
    <button type="button" class={`chip chip-btn${props.active ? ' active' : ''}`} aria-pressed={!!props.active} onClick={props.onClick}>
      {props.children}
    </button>
  );
}

/** Modal dialog (native <dialog>: focus handling and Escape for free). Bottom sheet on phones. */
export function Sheet(props: { open: boolean; onClose: () => void; title: string; children: ComponentChildren; footer?: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);
  return (
    <dialog
      ref={ref}
      class="sheet"
      aria-label={props.title}
      onClose={props.onClose}
      onClick={(e) => {
        if (e.target === ref.current) props.onClose(); // click on the backdrop
      }}
    >
      <div class="sheet-inner">
        <header class="sheet-head">
          <h2>{props.title}</h2>
          <button type="button" class="icon-btn" onClick={props.onClose} aria-label={t('common.close')}>
            <Icon name="close" />
          </button>
        </header>
        <div class="sheet-body">{props.children}</div>
        {props.footer && <footer class="sheet-foot">{props.footer}</footer>}
      </div>
    </dialog>
  );
}

/** Only http(s) links from data are rendered as links (no javascript: etc.). */
export function safeUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}
