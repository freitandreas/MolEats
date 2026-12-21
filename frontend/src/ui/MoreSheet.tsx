import { lastSyncAt, syncState } from '../data/store';
import { syncNow } from '../data/sync';
import { me } from '../data/session';
import { formatRelative, lang, t } from '../i18n';
import { installPrompt, isIos, isStandalone } from '../pwa';
import type { Lang } from '../types';
import { Sheet } from './common';
import { setLanguage } from './account/language';
import { Icon } from './icons';
import { openFeedback } from './feedback';
import { startTour } from './tour/state';

export function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const synced = lastSyncAt.value;
  return (
    <Sheet open={open} onClose={onClose} title="MolEats">
      {me.value && (
        <section class="more-section">
          <a class="more-account" href="#/me" onClick={onClose}>
            <Icon name="user" size={18} /> {t('profile.title')} · {me.value.name}
          </a>
        </section>
      )}
      <section class="more-section">
        <h3>{t('more.language')}</h3>
        <div class="segmented" role="group" aria-label={t('more.language')}>
          {(['de', 'en'] as Lang[]).map((l) => (
            <button type="button" key={l} class={lang.value === l ? 'active' : ''} aria-pressed={lang.value === l} onClick={() => setLanguage(l)}>
              {l === 'de' ? 'Deutsch' : 'English'}
            </button>
          ))}
        </div>
      </section>

      <section class="more-section">
        <h3>{t('more.install')}</h3>
        {isStandalone.value ? (
          <p class="muted">{t('more.installed')}</p>
        ) : installPrompt.value ? (
          <button type="button" class="btn btn-primary" onClick={() => void installPrompt.value?.prompt()}>
            {t('more.installButton')}
          </button>
        ) : (
          <p class="muted">{isIos ? t('more.installIos') : t('more.installAndroid')}</p>
        )}
      </section>

      <section class="more-section more-links">
        <button
          type="button"
          class="btn"
          onClick={() => {
            onClose();
            openFeedback();
          }}
        >
          <Icon name="feedback" size={18} /> {t('feedback.open')}
        </button>
        <button
          type="button"
          class="btn btn-ghost"
          onClick={() => {
            onClose();
            startTour();
          }}
        >
          <Icon name="help" size={18} /> {t('more.tour')}
        </button>
        <a class="btn btn-ghost" href="#/privacy" onClick={onClose}>
          <Icon name="shield" size={18} /> {t('privacy.title')}
        </a>
      </section>

      <section class="more-section">
        <h3>{t('more.about')}</h3>
        <p class="muted">{t('more.aboutText')}</p>
        <p class="sync-line">
          <span class="muted">{synced ? t('sync.asOf', { time: formatRelative(synced) }) : t('sync.never')}</span>
          <button type="button" class="icon-btn" aria-label={t('sync.syncing')} disabled={syncState.value === 'syncing'} onClick={() => void syncNow()}>
            <Icon name="refresh" size={18} />
          </button>
        </p>
      </section>
    </Sheet>
  );
}
