import { me } from '../../data/session';
import { userById } from '../../data/store';
import { DIET_LABELS } from '../../domain/labels';
import type { RatingSummary } from '../../domain/scores';
import { formatDate, formatNumber, label, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { DIETS, type Rating } from '../../types';
import { Avatar } from '../account/Avatar';
import { Stars } from '../common';

export const RATING_DETAILS = { place: ['food', 'value', 'service', 'ambience'], recipe: ['taste', 'ease'] } as const;

/** Average, detail averages and every member's rating. */
export function RatingsSection({ rating: r, ratings, details = RATING_DETAILS.place }: { rating: RatingSummary; ratings: Rating[]; details?: readonly string[] }) {
  const mine = me.value?.id;
  const sorted = [...ratings].sort((a, b) => (a.userId === mine ? -1 : b.userId === mine ? 1 : (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')));
  return (
    <>
      {r.overall === null ? (
        <p class="muted">{t('rating.none')}</p>
      ) : (
        <div class="rating-block">
          <span class="rating-big">{formatNumber(r.overall)}</span>
          <Stars value={r.overall} />
          <span class="muted">{tn('rating.count', r.count)}</span>
        </div>
      )}
      {details.some((d) => r.details[d]) && (
        <dl class="detail-scores">
          {details.filter((d) => r.details[d]).map((d) => (
            <div key={d}>
              <dt>{t(`rating.detail.${d}` as MessageKey)}</dt>
              <dd>
                <Stars value={r.details[d].avg} size="sm" /> <span class="muted">{formatNumber(r.details[d].avg)}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {sorted.length > 0 && (
        <ul class="rating-list">
          {sorted.map((x) => {
            const u = userById.value.get(x.userId);
            const diets = DIETS.filter((d) => x.diets?.[d]);
            return (
              <li key={x.id} class={x.userId === mine ? 'is-mine' : ''}>
                <Avatar userId={x.userId} name={u?.name} photoId={u?.avatarPhotoId} size={28} />
                <div>
                  <div class="rating-line">
                    <strong>{x.userId === mine ? t('rating.you') : (u?.name ?? t('common.formerMember'))}</strong>
                    <Stars value={x.overall} size="sm" />
                    <span class="muted small">{formatDate(x.updatedAt ?? x.createdAt)}</span>
                  </div>
                  {diets.length > 0 && (
                    <div class="muted small">{diets.map((d) => `${label(DIET_LABELS, d)} ${'★'.repeat(x.diets![d]!)}`).join(' · ')}</div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
