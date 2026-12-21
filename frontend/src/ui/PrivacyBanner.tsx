import { signal } from '@preact/signals';
import { t } from '../i18n';

/**
 * One-time note at the first visit. MolEats sets no tracking or advertising cookies, so there is nothing
 * to consent to – the banner says what is stored and links the privacy note.
 */
const KEY = 'moleats.privacyNotice';
const VERSION = '1';

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === VERSION;
  } catch {
    return false;
  }
}

const open = signal(!seen());
/** The first-visit note is showing (the tour offer waits for it). */
export const privacyNoticeOpen = open;

export function PrivacyBanner() {
  if (!open.value) return null;
  const ok = () => {
    open.value = false;
    try {
      localStorage.setItem(KEY, VERSION);
    } catch {
      /* shows again next time */
    }
  };
  return (
    <div class="privacy-banner" role="region" aria-label={t('banner.label')}>
      <p>
        {t('banner.text')} <a href="#/privacy">{t('banner.more')}</a>
      </p>
      <button type="button" class="btn btn-primary btn-sm" onClick={ok}>
        {t('banner.ok')}
      </button>
    </div>
  );
}
