import { useEffect, useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { errorText } from '../../errors';
import { formatDate, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { showNotice } from '../notice';
import { go } from '../router';
import { decisionNotice, type StatusResult } from './AdminPage';
import { PageTop } from './ProfilePage';

interface ReviewInfo {
  user: { name: string; email: string; requestNote: string; createdAt: string; status: string };
  used: boolean;
  expired: boolean;
}

/** Opened from the admin's join-request email (#/review/<token>): works without signing in, once. */
export function ReviewPage({ token }: { token: string }) {
  const [info, setInfo] = useState<ReviewInfo | null>(null);
  const [error, setError] = useState(token ? '' : t('review.gone'));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');

  useEffect(() => {
    if (!token) return;
    callApi<ReviewInfo>('review.info', { token })
      .then(setInfo)
      .catch((e) => setError(errorText(e)));
  }, [token]);

  async function decide(decision: 'approve' | 'reject') {
    if (!info) return;
    if (decision === 'reject' && !confirm(t('admin.rejectConfirm', { name: info.user.name }))) return;
    setBusy(true);
    try {
      const res = await callApi<StatusResult>('review.decide', { token, decision });
      const text = decisionNotice(info.user, res);
      setResult(text);
      showNotice(text, res.mailError ? 'error' : 'ok');
      setInfo({ ...info, used: true, user: { ...info.user, status: res.status } });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const toMembers = (
    <button type="button" class="btn" onClick={() => go('#/admin')}>
      {t('review.toMembers')}
    </button>
  );

  if (error || !info) {
    return (
      <div class="detail page">
        <PageTop />
        <h1>{t('review.title')}</h1>
        {error ? <p>{error}</p> : <p class="muted">{t('common.loading')}</p>}
        {error && <div class="actions">{toMembers}</div>}
      </div>
    );
  }

  const u = info.user;
  const open = !info.used && !info.expired && u.status === 'pending';
  return (
    <div class="detail page">
      <PageTop />
      <h1>{t('review.title')}</h1>
      <dl class="review-facts">
        <dt>{t('profile.name')}</dt>
        <dd>{u.name}</dd>
        <dt>{t('profile.email')}</dt>
        <dd>{u.email}</dd>
        {u.requestNote && (
          <>
            <dt>{t('review.note')}</dt>
            <dd class="user-note">{u.requestNote}</dd>
          </>
        )}
      </dl>
      <p class="muted small">{t('admin.requested', { date: formatDate(u.createdAt) })}</p>
      {result && <p class="notice">{result}</p>}
      {open ? (
        <div class="actions">
          <button type="button" class="btn btn-primary" disabled={busy} onClick={() => void decide('approve')}>
            {t('admin.approve')}
          </button>
          <button type="button" class="btn" disabled={busy} onClick={() => void decide('reject')}>
            {t('admin.reject')}
          </button>
          {busy && <span class="spinner" aria-hidden="true" />}
        </div>
      ) : (
        <>
          {!result && (
            <p class="muted">
              {info.expired && u.status === 'pending'
                ? t('review.expired')
                : t('review.decided', { status: t(`status.${u.status}` as MessageKey) })}
            </p>
          )}
          <div class="actions">{toMembers}</div>
        </>
      )}
    </div>
  );
}
