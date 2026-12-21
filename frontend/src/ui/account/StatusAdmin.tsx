import { useEffect, useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { buildId } from '../../data/errorReport';
import { errorText } from '../../errors';
import { formatNumber, formatRelative, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { Icon } from '../icons';
import { showNotice } from '../notice';

interface LogEntry {
  /** server | client | job */
  k: string;
  /** action, screen or job */
  a: string;
  m: string;
  d?: string;
  n: number;
  f: string;
  l: string;
}

interface ServerStatus {
  version: number;
  serverTime: string;
  revs: { main: number; prices: number; epoch: string };
  mailQuota: number;
  setupNeeded: boolean;
  tabs: { name: string; missing?: boolean; rows: number; missingCols: string[] }[];
  jobs: { handler: string; installed: boolean; type: string; lastRun: string }[];
  errors: LogEntry[];
}

const when = (iso: string) => formatRelative(Date.parse(iso));

/** Health of the backend (tabs, triggers, email quota) and the error log. */
export function StatusAdmin() {
  const [s, setS] = useState<ServerStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => {
    setError('');
    setBusy(true);
    callApi<ServerStatus>('admin.status')
      .then(setS)
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };
  useEffect(load, []);

  async function clear() {
    if (!confirm(t('admin.status.clearConfirm'))) return;
    try {
      await callApi('admin.clearErrors');
      setS((x) => (x ? { ...x, errors: [] } : x));
    } catch (e) {
      showNotice(errorText(e), 'error');
    }
  }

  const problems: string[] = [];
  if (s) {
    if (s.setupNeeded) problems.push(t('admin.status.setup'));
    for (const tab of s.tabs) {
      if (tab.missing) problems.push(t('admin.status.tabMissing', { name: tab.name }));
      else if (tab.missingCols.length) problems.push(t('admin.status.colsMissing', { name: tab.name, cols: tab.missingCols.join(', ') }));
    }
    if (s.mailQuota < 30) problems.push(t('admin.status.mailLow', { n: s.mailQuota }));
  }

  return (
    <section class="detail-section admin-status" id="status">
      <div class="section-head">
        <h2>{t('admin.status.title')}</h2>
        <button type="button" class="link-btn" disabled={busy} onClick={load}>
          {t('admin.status.refresh')}
        </button>
      </div>
      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}
      {!s && !error && <p class="muted">{t('common.loading')}</p>}
      {s && (
        <>
          <ul class="status-list">
            {problems.map((p) => (
              <li key={p} class="status-item is-warn">
                <Icon name="alert" />
                <span>{p}</span>
              </li>
            ))}
            {!s.tabs.some((x) => x.missing || x.missingCols.length) && (
              <li class="status-item is-ok">
                <Icon name="check" />
                <span>{t('admin.status.tabsOk', { n: s.tabs.length })}</span>
              </li>
            )}
            {s.jobs.map((j) => (
              <li key={j.handler} class={`status-item ${j.installed ? 'is-ok' : 'is-warn'}`}>
                <Icon name={j.installed ? 'check' : 'alert'} />
                <span>
                  {t(`admin.status.job.${j.handler}` as MessageKey)}:{' '}
                  {!j.installed ? t('admin.status.jobMissing') : j.lastRun ? t('admin.status.jobLast', { when: when(j.lastRun) }) : t('admin.status.jobNever')}
                </span>
              </li>
            ))}
            <li class="status-item">
              <Icon name="mail" />
              <span>{t('admin.status.mail', { n: s.mailQuota })}</span>
            </li>
          </ul>
          <p class="muted small">{t('admin.status.revs', { main: s.revs.main, prices: s.revs.prices, v: s.version, build: buildId })}</p>
          <details class="status-tabs">
            <summary>{t('admin.status.tabs', { n: s.tabs.length })}</summary>
            <table class="price-table">
              <tbody>
                {s.tabs.map((tab) => (
                  <tr key={tab.name}>
                    <th scope="row">{tab.name}</th>
                    <td class="num">{tab.missing ? '–' : formatNumber(tab.rows, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>

          <div class="section-head">
            <h3>
              {t('admin.status.errors')} {s.errors.length ? `(${s.errors.length})` : ''}
            </h3>
            {s.errors.length > 0 && (
              <button type="button" class="link-btn" onClick={() => void clear()}>
                {t('admin.status.clear')}
              </button>
            )}
          </div>
          {!s.errors.length && <p class="muted">{t('admin.status.noErrors')}</p>}
          <ul class="error-log">
            {s.errors.map((e) => (
              <li key={`${e.k}|${e.a}|${e.m}`} class="error-entry">
                <div class="feedback-meta">
                  <span class={`chip chip-sm error-kind is-${e.k}`}>{t(`admin.status.kind.${e.k}` as MessageKey)}</span>
                  <strong>{e.a}</strong>
                  {e.n > 1 && <span class="chip chip-sm">{t('admin.status.times', { n: e.n })}</span>}
                  <small class="muted">{e.n > 1 ? t('admin.status.firstLast', { first: when(e.f), last: when(e.l) }) : when(e.l)}</small>
                </div>
                <code class="error-message">{e.m}</code>
                {e.d && <small class="muted error-where">{e.d}</small>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
