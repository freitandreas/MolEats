import { useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { clearOutbox } from '../../data/outbox';
import { forgetKitchen } from '../../data/kitchen';
import { endSession, me } from '../../data/session';
import { t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { Icon } from '../icons';
import { openFeedback } from '../feedback';
import { PageTop } from './ProfilePage';

const SECTIONS: { title: MessageKey; text: MessageKey[] }[] = [
  { title: 'privacy.device.title', text: ['privacy.device.text', 'privacy.device.cookies'] },
  { title: 'privacy.server.title', text: ['privacy.server.text', 'privacy.server.devices', 'privacy.server.errors'] },
  { title: 'privacy.kitchen.title', text: ['privacy.kitchen.text', 'privacy.kitchen.sync'] },
  { title: 'privacy.prices.title', text: ['privacy.prices.text', 'privacy.prices.receipts'] },
];
const SERVICES: MessageKey[] = ['privacy.services.pages', 'privacy.services.google', 'privacy.services.osm', 'privacy.services.wiki', 'privacy.services.ai'];

/** Plain-language note on what is stored where, and a way to delete this device's data. */
export function PrivacyPage() {
  const [busy, setBusy] = useState(false);

  async function clearDevice() {
    if (!confirm(t('privacy.clearConfirm'))) return;
    setBusy(true);
    if (me.value) {
      try {
        await callApi('auth.signOut');
      } catch {
        /* the session also ends on its own */
      }
    }
    clearOutbox();
    endSession();
    forgetKitchen();
    try {
      // Only this app's keys: other apps on the same github.io address share the storage.
      for (const k of Object.keys(localStorage)) if (k.startsWith('moleats.')) localStorage.removeItem(k);
    } catch {
      /* blocked */
    }
    indexedDB.deleteDatabase('moleats');
    location.hash = '#/';
    location.reload();
  }

  return (
    <div class="detail page privacy-page">
      <PageTop />
      <h1>
        <Icon name="shield" /> {t('privacy.title')}
      </h1>
      <p>{t('privacy.intro')}</p>
      {SECTIONS.map((s) => (
        <section key={s.title} class="detail-section">
          <h2>{t(s.title)}</h2>
          {s.text.map((k) => (
            <p key={k}>{t(k)}</p>
          ))}
        </section>
      ))}
      <section class="detail-section">
        <h2>{t('privacy.services.title')}</h2>
        <ul class="plain-list">
          {SERVICES.map((k) => (
            <li key={k}>{t(k)}</li>
          ))}
        </ul>
      </section>
      <section class="detail-section">
        <h2>{t('privacy.rights.title')}</h2>
        <p>{t('privacy.rights.text')}</p>
        <p>
          <button type="button" class="link-btn" onClick={() => openFeedback('account')}>
            {t('privacy.rights.ask')}
          </button>
        </p>
      </section>
      <section class="detail-section">
        <h2>{t('privacy.clear.title')}</h2>
        <p>{t('privacy.clear.text')}</p>
        <button type="button" class="btn" disabled={busy} onClick={() => void clearDevice()}>
          <Icon name="trash" size={18} /> {t('privacy.clear.button')}
        </button>
      </section>
    </div>
  );
}
