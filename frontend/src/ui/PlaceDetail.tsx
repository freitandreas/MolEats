import { useEffect } from 'preact/hooks';
import { dataReady, placeInfoById, selectedId } from '../data/store';
import { DIET_LABELS, TAGS, districtLabel } from '../domain/labels';
import type { PlaceInfo } from '../domain/places';
import type { DietInfo, MenuDietStats } from '../domain/scores';
import { formatDate, formatNumber, label, lt, t, tn } from '../i18n';
import type { MessageKey } from '../i18n/en';
import { DIETS } from '../types';
import { Stars, safeUrl } from './common';
import { Icon } from './icons';
import { cuisineText, priceText } from './PlaceCard';
import { back, go, isDesktop } from './router';

const OUTDATED_MS = 365 * 24 * 3600 * 1000;
const isOutdated = (iso?: string) => !!iso && Date.now() - new Date(iso).getTime() > OUTDATED_MS;

export function PlaceDetail({ id }: { id: string }) {
  const info = placeInfoById.value.get(id);

  useEffect(() => {
    selectedId.value = id; // highlight on the map (desktop shows both)
  }, [id]);

  if (!info) {
    return (
      <div class="detail">
        <TopBar />
        <p class="empty">{dataReady.value ? t('place.notFound') : t('common.loading')}</p>
        {dataReady.value && (
          <button type="button" class="btn" onClick={() => go('#/list')}>
            {t('place.toList')}
          </button>
        )}
      </div>
    );
  }
  const p = info.place;
  const address = [p.address, [p.postcode, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name}, ${address}`)}`;
  const website = safeUrl(p.website);
  const note = lt(p.note);

  return (
    <article class="detail">
      <TopBar />
      <header class="detail-head">
        <h1>{p.name}</h1>
        <p class="detail-sub">{cuisineText(info)}</p>
        <div class="detail-facts">
          {p.priceLevel ? (
            <span class="fact" title={t('place.price')}>
              <strong class="price">{priceText(p.priceLevel)}</strong> {t(`place.priceRange.${p.priceLevel}` as MessageKey)}
              <small>
                {' · '}
                {p.priceSource === 'menu' ? t('place.fromMenu') : t('place.estimate')}
                {p.priceUpdatedAt ? `, ${formatDate(p.priceUpdatedAt)}` : ''}
                {isOutdated(p.priceUpdatedAt) ? ` · ${t('place.outdated')}` : ''}
              </small>
            </span>
          ) : null}
          {info.district ? <span class="fact">{districtLabel(info.district)}</span> : null}
        </div>
        {p.tags?.length ? (
          <div class="card-tags">
            {p.tags.map((tag) => (
              <span class="chip" key={tag}>
                {label(TAGS, tag)}
              </span>
            ))}
          </div>
        ) : null}
        {note && <p class="note">{note}</p>}
      </header>

      <section class="detail-section">
        <div class="actions">
          <a class="btn" href={mapsUrl} target="_blank" rel="noopener noreferrer">
            <Icon name="external" /> {t('place.openInMaps')}
          </a>
          {website && (
            <a class="btn" href={website} target="_blank" rel="noopener noreferrer">
              <Icon name="globe" /> {t('place.website')}
            </a>
          )}
          {p.phone && (
            <a class="btn" href={`tel:${String(p.phone).replace(/[^\d+]/g, '')}`}>
              <Icon name="phone" /> {t('place.call')}
            </a>
          )}
          {!isDesktop.value && p.lat != null && (
            <button type="button" class="btn" onClick={() => go('#/')}>
              <Icon name="pin" /> {t('place.showOnMap')}
            </button>
          )}
        </div>
        <p class="address">{address}</p>
      </section>

      <section class="detail-section">
        <h2>{t('place.ratings')}</h2>
        <RatingBlock info={info} />
      </section>

      <section class="detail-section">
        <h2>{t('place.diets')}</h2>
        <ul class="diet-list">
          {DIETS.map((d) => (
            <li key={d}>
              <DietRow name={label(DIET_LABELS, d)} info={info.diets[d]} />
            </li>
          ))}
        </ul>
      </section>

      <section class="detail-section">
        <h2>{t('place.menu')}</h2>
        {info.menu ? null : <p class="muted">{t('place.menuNone')}</p>}
      </section>

      <section class="detail-section">
        <h2>{t('place.comments')}</h2>
        <p class="muted">{t('place.commentsNone')}</p>
      </section>

      <footer class="detail-foot muted">
        {p.createdAt && <span>{t('place.added', { date: formatDate(p.createdAt) })}</span>}
        {p.updatedAt && p.updatedAt !== p.createdAt && <span>{t('place.updated', { date: formatDate(p.updatedAt) })}</span>}
      </footer>
    </article>
  );
}

function TopBar() {
  return (
    <div class="detail-top">
      <button type="button" class="icon-btn" onClick={() => back('#/list')} aria-label={t('place.back')}>
        <Icon name="back" />
      </button>
    </div>
  );
}

function RatingBlock({ info }: { info: PlaceInfo }) {
  const r = info.rating;
  if (r.overall === null) return <p class="muted">{t('rating.none')}</p>;
  return (
    <div class="rating-block">
      <span class="rating-big">{formatNumber(r.overall)}</span>
      <Stars value={r.overall} />
      <span class="muted">{tn('rating.count', r.count)}</span>
    </div>
  );
}

function DietRow({ name, info }: { name: string; info: DietInfo }) {
  return (
    <div class="diet-row">
      <div class="diet-row-head">
        <span class="diet-name">{name}</span>
        {info.combined !== null ? <Stars value={info.combined} size="sm" /> : <span class="muted">{t('place.dietNoInfo')}</span>}
      </div>
      {info.menu && (
        <p class="diet-source">
          <span class="diet-source-label">{t('place.dietMenu')}</span> <Stars value={info.menu.stars} size="sm" /> · {statsText(info.menu.stats)}
        </p>
      )}
      {info.members && (
        <p class="diet-source">
          <span class="diet-source-label">{t('place.dietMembers')}</span> <Stars value={info.members.avg} size="sm" /> ·{' '}
          {tn('rating.count', info.members.count)}
        </p>
      )}
      {!info.menu && !info.members && info.estimate !== undefined && <p class="diet-source muted">{t('place.dietEstimate')}</p>}
    </div>
  );
}

function statsText(s: MenuDietStats): string {
  const part = (key: MessageKey, c: { yes: number; total: number }) => (c.total ? `${t(key)} ${t('place.ofTotal', { a: c.yes, b: c.total })}` : '');
  const onRequest = s.mains.onRequest + s.startersSides.onRequest + s.desserts.onRequest;
  return [
    part('place.course.mains', s.mains),
    part('place.course.startersSides', s.startersSides),
    part('place.course.desserts', s.desserts),
    onRequest ? t('place.onRequest', { n: onRequest }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
