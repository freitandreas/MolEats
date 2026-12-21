import { useState } from 'preact/hooks';
import { ApiError } from '../data/api';
import { discard, flushOutbox, refused, sending, waiting, type OutboxItem, type OutboxKind } from '../data/outbox';
import { errorText } from '../errors';
import { formatRelative, t, tn } from '../i18n';
import { Sheet } from './common';
import { CopyButton } from './copy';
import { Icon, type IconName } from './icons';

const KIND_ICON: Record<OutboxKind, IconName> = {
  rating: 'star',
  comment: 'chat',
  photo: 'camera',
  save: 'bookmark',
  place: 'edit',
  feedback: 'feedback',
};

/** Pill under the top bar while changes wait for a connection (or were refused); opens the list. */
export function OutboxPill() {
  const [open, setOpen] = useState(false);
  const w = waiting.value.length;
  const f = refused.value.length;
  if (!w && !f && !open) return null;
  return (
    <>
      {(w > 0 || f > 0) && (
        <button type="button" class={`toast toast-outbox${f && !w ? ' toast-error' : ''}`} onClick={() => setOpen(true)} aria-haspopup="dialog">
          {sending.value ? <span class="spinner" aria-hidden="true" /> : <Icon name={f && !w ? 'alert' : 'cloudOff'} size={16} />}
          <span>{w ? (sending.value ? t('outbox.pillSending', { n: w }) : tn('outbox.pill', w)) : tn('outbox.pillRefused', f)}</span>
        </button>
      )}
      <OutboxSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function Item({ item }: { item: OutboxItem }) {
  return (
    <li class={`outbox-item${item.failed ? ' is-failed' : ''}`}>
      <Icon name={KIND_ICON[item.kind] ?? 'send'} size={18} />
      <div class="outbox-main">
        <strong>{item.label}</strong>
        <small class="muted">
          {formatRelative(item.createdAt)}
          {item.failed ? ` · ${errorText(new ApiError(item.failed, ''))}` : ''}
        </small>
        {item.failed && item.text && <q class="outbox-text">{item.text}</q>}
      </div>
      <div class="outbox-actions">
        {item.failed && item.text && <CopyButton text={item.text} label={t('outbox.copyText')} />}
        <button
          type="button"
          class="link-btn"
          onClick={() => {
            if (item.failed || confirm(t('outbox.discardConfirm'))) discard(item.id);
          }}
        >
          {item.failed ? t('outbox.remove') : t('outbox.discard')}
        </button>
      </div>
    </li>
  );
}

export function OutboxSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const w = waiting.value;
  const f = refused.value;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('outbox.title')}
      footer={
        w.length > 0 && (
          <button type="button" class="btn btn-primary" disabled={sending.value} onClick={() => void flushOutbox()}>
            {sending.value ? t('outbox.pillSending', { n: w.length }) : t('outbox.sendNow')}
          </button>
        )
      }
    >
      {!w.length && !f.length && <p class="muted">{t('outbox.empty')}</p>}
      {w.length > 0 && (
        <>
          <p class="muted">{t('outbox.intro')}</p>
          <ul class="outbox-list">
            {w.map((i) => (
              <Item key={i.id} item={i} />
            ))}
          </ul>
        </>
      )}
      {f.length > 0 && (
        <section class="outbox-refused">
          <h3>{t('outbox.refusedTitle')}</h3>
          <p class="muted">{t('outbox.refusedIntro')}</p>
          <ul class="outbox-list">
            {f.map((i) => (
              <Item key={i.id} item={i} />
            ))}
          </ul>
        </section>
      )}
    </Sheet>
  );
}
