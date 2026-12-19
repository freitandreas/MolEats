import { lastSyncAt, syncState } from '../data/store';
import { syncNow } from '../data/sync';
import { formatRelative, lang, t } from '../i18n';
import { installPrompt, isIos, isStandalone } from '../pwa';
import type { Lang } from '../types';
import { Sheet } from './common';
import { Icon } from './icons';

export function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const synced = lastSyncAt.value;
  return (
    <Sheet open={open} onClose={onClose} title="MolEats">
      <section class="more-section">
        <h3>{t('more.language')}</h3>
        <div class="segmented" role="group" aria-label={t('more.language')}>
          {(['de', 'en'] as Lang[]).map((l) => (
            <button type="button" key={l} class={lang.value === l ? 'active' : ''} aria-pressed={lang.value === l} onClick={() => (lang.value = l)}>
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
