import { useState } from 'preact/hooks';
import { send as sendChange } from '../../data/outbox';
import { newClientId } from '../../data/write';
import { errorText } from '../../errors';
import { lang, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { Sheet } from '../common';
import { FEEDBACK_AREAS, feedbackRequest, type FeedbackArea } from '../feedback';
import { showNotice } from '../notice';
import { StarInput } from '../StarInput';

const KINDS = ['idea', 'bug', 'praise', 'question'] as const;
type Kind = (typeof KINDS)[number];

/** Feedback on a part of the app or an idea for a new feature (rendered by App while feedbackRequest is set). */
export function FeedbackSheet() {
  const req = feedbackRequest.value;
  if (!req) return null;
  return <FeedbackForm key={req.area ?? ''} start={req.area} />;
}

function FeedbackForm({ start }: { start?: FeedbackArea }) {
  const [area, setArea] = useState<FeedbackArea>(start ?? 'app');
  const [kind, setKind] = useState<Kind>(start === 'new' ? 'idea' : 'idea');
  const [text, setText] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [clientId] = useState(newClientId);
  const close = () => (feedbackRequest.value = null);

  async function send(e?: Event) {
    e?.preventDefault();
    if (text.trim().length < 3) return setError(t('feedback.tooShort'));
    setBusy(true);
    setError('');
    try {
      const r = await sendChange('feedback.send', { clientId, area, kind, text: text.trim(), lang: lang.value, ...(rating ? { rating } : {}) }, {
        kind: 'feedback',
        label: t('outbox.label.feedback'),
        text: text.trim(),
      });
      showNotice(r.queued ? t('outbox.queued') : t('feedback.thanks'));
      close();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={close}
      title={t('feedback.title')}
      footer={
        <button type="button" class="btn btn-primary" disabled={busy || !text.trim()} onClick={() => void send()}>
          {busy ? t('common.saving') : t('feedback.send')}
        </button>
      }
    >
      <form class="form feedback-form" onSubmit={(e) => void send(e)}>
        <p class="muted">{t('feedback.intro')}</p>
        <label class="select field">
          <span>{t('feedback.area')}</span>
          <select value={area} onChange={(e) => setArea(e.currentTarget.value as FeedbackArea)}>
            {FEEDBACK_AREAS.map((a) => (
              <option key={a} value={a}>
                {t(`feedback.area.${a}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
        <div class="field">
          <span>{t('feedback.kind')}</span>
          <div class="segmented" role="group" aria-label={t('feedback.kind')}>
            {KINDS.map((k) => (
              <button key={k} type="button" class={kind === k ? 'active' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>
                {t(`feedback.kind.${k}` as MessageKey)}
              </button>
            ))}
          </div>
        </div>
        <label class="field">
          <span>{t(area === 'new' ? 'feedback.textNew' : 'feedback.text')}</span>
          <textarea rows={5} maxLength={2000} value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder={t(`feedback.hint.${kind}` as MessageKey)} />
        </label>
        {area !== 'new' && (
          <div class="field">
            <span>{t('feedback.rating')}</span>
            <StarInput value={rating} onChange={setRating} label={t('feedback.rating')} optional />
          </div>
        )}
        <p class="muted small">{t('feedback.who')}</p>
        {error && (
          <p class="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
}
