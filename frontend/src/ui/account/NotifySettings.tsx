import { useState } from 'preact/hooks';
import { setNotify, settings } from '../../data/notify';
import { t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import type { NotifySettings } from '../../types';
import { showNotice } from '../notice';

const PERSONAL: NotifySettings['personal'][] = ['hourly', 'daily', 'off'];
const NEWS: NotifySettings['news'][] = ['daily', 'weekly', 'off'];

/** Profile section: how often notification emails come. */
export function NotifySettingsSection() {
  const s = settings.value;
  const [busy, setBusy] = useState(false);
  async function change(patch: Partial<Pick<NotifySettings, 'personal' | 'news'>>) {
    setBusy(true);
    if (await setNotify(patch)) showNotice(t('notify.saved'));
    setBusy(false);
  }
  return (
    <section class="detail-section notify-settings" id="notify-settings">
      <h2>{t('notify.settings')}</h2>
      <label class="field">
        <span>{t('notify.personal')}</span>
        <select value={s.personal} disabled={busy} onChange={(e) => void change({ personal: e.currentTarget.value as NotifySettings['personal'] })}>
          {PERSONAL.map((v) => (
            <option key={v} value={v}>
              {t(`notify.personal.${v}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        <span>{t('notify.news')}</span>
        <select value={s.news} disabled={busy} onChange={(e) => void change({ news: e.currentTarget.value as NotifySettings['news'] })}>
          {NEWS.map((v) => (
            <option key={v} value={v}>
              {t(`notify.news.${v}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      <p class="muted small">
        {t('notify.settingsHint')} <a href="#/notifications">{t('notify.open')}</a>
      </p>
    </section>
  );
}
