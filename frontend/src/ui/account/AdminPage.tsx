import { useEffect, useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { isAdmin, me, requireSignIn } from '../../data/session';
import { errorText } from '../../errors';
import { formatDate, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { showNotice } from '../notice';
import { Avatar } from './Avatar';
import { PageTop } from './ProfilePage';
import { StatusAdmin } from './StatusAdmin';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'pending' | 'active' | 'blocked' | 'rejected';
  requestNote: string;
  avatarPhotoId: string;
  createdAt: string;
  approvedAt: string;
  lastSeenAt: string;
}

export interface StatusResult {
  status: string;
  mailed: boolean;
  mailError?: string;
}

/** Message after approving/declining, shared with the review page. */
export function decisionNotice(user: { name: string; email: string }, res: StatusResult): string {
  if (res.status === 'rejected') return t('admin.declined');
  if (res.status !== 'active') return t('admin.updated');
  if (res.mailed) return t('admin.welcomeSent', { email: user.email });
  if (res.mailError) {
    const reason = res.mailError === 'email_quota' ? t('error.email_quota') : t('error.server');
    return t('admin.welcomeFailed', { name: user.name, reason });
  }
  return t('admin.updated');
}

const SECTIONS: { status: AdminUser['status']; title: MessageKey }[] = [
  { status: 'pending', title: 'admin.requests' },
  { status: 'active', title: 'admin.members' },
  { status: 'blocked', title: 'admin.blocked' },
  { status: 'rejected', title: 'admin.rejected' },
];

export function AdminPage() {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const signedIn = !!me.value;
  const admin = isAdmin.value;

  const load = () => {
    setError('');
    callApi<{ users: AdminUser[] }>('admin.users')
      .then((res) => setUsers(res.users))
      .catch((e) => setError(errorText(e)));
  };
  useEffect(() => {
    if (admin) load();
  }, [admin]);

  if (!signedIn || !admin) {
    return (
      <div class="detail page">
        <PageTop fallback="#/me" />
        <h1>{t('admin.title')}</h1>
        <p class="muted">{signedIn ? t('admin.forbidden') : t('profile.notSignedIn')}</p>
        {!signedIn && (
          <button type="button" class="btn btn-primary" onClick={() => requireSignIn()}>
            {t('account.signIn')}
          </button>
        )}
      </div>
    );
  }

  async function setStatus(u: AdminUser, status: 'active' | 'blocked' | 'rejected') {
    if (status === 'blocked' && !confirm(t('admin.blockConfirm', { name: u.name }))) return;
    if (status === 'rejected' && !confirm(t('admin.rejectConfirm', { name: u.name }))) return;
    setBusyId(u.id);
    try {
      const res = await callApi<StatusResult>('admin.setStatus', { userId: u.id, status });
      showNotice(decisionNotice(u, res), res.mailError ? 'error' : 'ok', res.mailError ? 9000 : 4000);
      setUsers((list) => (list ?? []).map((x) => (x.id === u.id ? { ...x, status: res.status as AdminUser['status'] } : x)));
    } catch (e) {
      showNotice(errorText(e), 'error');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div class="detail page">
      <PageTop fallback="#/me" />
      <h1>{t('admin.title')}</h1>
      {error && (
        <p class="form-error" role="alert">
          {error}{' '}
          <button type="button" class="link-btn" onClick={load}>
            {t('common.retry')}
          </button>
        </p>
      )}
      {!users && !error && <p class="muted">{t('common.loading')}</p>}
      {users &&
        SECTIONS.map(({ status, title }) => {
          const list = users.filter((u) => u.status === status);
          if (!list.length && status !== 'pending') return null;
          return (
            <section class="detail-section" key={status}>
              <h2>
                {t(title)} {list.length ? `(${list.length})` : ''}
              </h2>
              {!list.length && <p class="muted">{t('admin.noRequests')}</p>}
              <ul class="user-list">
                {list.map((u) => (
                  <li class="user-row" key={u.id}>
                    <Avatar userId={u.id} name={u.name} photoId={u.avatarPhotoId} size={40} />
                    <div class="user-main">
                      <strong>
                        {u.name}
                        {u.role === 'admin' && <span class="chip chip-sm">{t('profile.roleAdmin')}</span>}
                      </strong>
                      <span class="muted user-email">{u.email}</span>
                      {u.requestNote && status === 'pending' && <q class="user-note">{u.requestNote}</q>}
                      <small class="muted">
                        {status === 'pending'
                          ? t('admin.requested', { date: formatDate(u.createdAt) })
                          : u.lastSeenAt
                            ? t('admin.lastSeen', { date: formatDate(u.lastSeenAt) })
                            : t('admin.neverSeen')}
                      </small>
                    </div>
                    {u.role !== 'admin' && (
                      <div class="user-actions">
                        {status === 'pending' && (
                          <>
                            <button type="button" class="btn btn-primary btn-sm" disabled={!!busyId} onClick={() => void setStatus(u, 'active')}>
                              {t('admin.approve')}
                            </button>
                            <button type="button" class="btn btn-sm" disabled={!!busyId} onClick={() => void setStatus(u, 'rejected')}>
                              {t('admin.reject')}
                            </button>
                          </>
                        )}
                        {status === 'active' && (
                          <button type="button" class="btn btn-sm" disabled={!!busyId} onClick={() => void setStatus(u, 'blocked')}>
                            {t('admin.block')}
                          </button>
                        )}
                        {status === 'blocked' && (
                          <button type="button" class="btn btn-sm" disabled={!!busyId} onClick={() => void setStatus(u, 'active')}>
                            {t('admin.unblock')}
                          </button>
                        )}
                        {status === 'rejected' && (
                          <button type="button" class="btn btn-sm" disabled={!!busyId} onClick={() => void setStatus(u, 'active')}>
                            {t('admin.approve')}
                          </button>
                        )}
                        {busyId === u.id && <span class="spinner" aria-hidden="true" />}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      <StatusAdmin />
      <FeedbackAdmin />
    </div>
  );
}

interface FeedbackRow {
  id: string;
  name: string;
  area: string;
  kind: string;
  rating: number | null;
  text: string;
  status: 'new' | 'done';
  createdAt: string;
}

/** Members' feedback: newest first; mark it done when handled. */
function FeedbackAdmin() {
  const [list, setList] = useState<FeedbackRow[] | null>(null);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const load = () => {
    setError('');
    callApi<{ feedback: FeedbackRow[] }>('admin.feedback')
      .then((res) => setList(res.feedback))
      .catch((e) => setError(errorText(e)));
  };
  useEffect(load, []);

  async function setStatus(f: FeedbackRow, status: 'new' | 'done') {
    setList((l) => (l ?? []).map((x) => (x.id === f.id ? { ...x, status } : x)));
    try {
      await callApi('admin.feedbackStatus', { id: f.id, status });
    } catch (e) {
      setList((l) => (l ?? []).map((x) => (x.id === f.id ? { ...x, status: f.status } : x)));
      showNotice(errorText(e), 'error');
    }
  }

  const fresh = (list ?? []).filter((f) => f.status === 'new');
  const shown = all ? (list ?? []) : fresh;
  return (
    <section class="detail-section admin-feedback">
      <div class="section-head">
        <h2>
          {t('admin.feedback')} {list ? `(${fresh.length})` : ''}
        </h2>
        {list && list.length > fresh.length && (
          <button type="button" class="link-btn" onClick={() => setAll(!all)}>
            {all ? t('admin.feedbackNew') : t('admin.feedbackAll', { n: list.length })}
          </button>
        )}
      </div>
      {error && (
        <p class="form-error" role="alert">
          {error}{' '}
          <button type="button" class="link-btn" onClick={load}>
            {t('common.retry')}
          </button>
        </p>
      )}
      {!list && !error && <p class="muted">{t('common.loading')}</p>}
      {list && !shown.length && <p class="muted">{t('admin.noFeedback')}</p>}
      <ul class="feedback-list">
        {shown.map((f) => (
          <li key={f.id} class={`feedback-item${f.status === 'done' ? ' is-done' : ''}`}>
            <div class="feedback-meta">
              <span class="chip chip-sm">{t(`feedback.kind.${f.kind}` as MessageKey)}</span>
              <span class="chip chip-sm">{t(`feedback.area.${f.area}` as MessageKey)}</span>
              {f.rating ? <span class="muted">★ {f.rating}</span> : null}
              <small class="muted">
                {f.name || '?'} · {formatDate(f.createdAt)}
              </small>
            </div>
            <p class="feedback-text">{f.text}</p>
            <button type="button" class="btn btn-sm" onClick={() => void setStatus(f, f.status === 'done' ? 'new' : 'done')}>
              {f.status === 'done' ? t('admin.feedbackReopen') : t('admin.feedbackDone')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
