import { dataReady } from '../../data/store';
import { t } from '../../i18n';
import { privacyNoticeOpen } from '../PrivacyBanner';
import { route } from '../router';
import { declineTour, startTour, tourOffer } from './state';

/** First visit, after the privacy note: offers the tour, on the map or list only (not on a shared link to a page). */
export function TourOffer() {
  const where = route.value.name;
  if (!tourOffer.value || privacyNoticeOpen.value || !dataReady.value || (where !== 'map' && where !== 'list')) return null;
  return (
    <div class="tour-offer" role="region" aria-label={t('tour.offer.label')}>
      <p>{t('tour.offer.text')}</p>
      <button type="button" class="btn btn-ghost btn-sm" onClick={declineTour}>
        {t('tour.offer.later')}
      </button>
      <button type="button" class="btn btn-primary btn-sm" onClick={startTour}>
        {t('tour.offer.start')}
      </button>
    </div>
  );
}
