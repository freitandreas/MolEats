import { useEffect } from 'preact/hooks';
import { me, requireSignIn } from '../data/session';
import { dataReady, historyByTarget, photosByTarget, placeInfoById, ratingsByTarget, selectedId, userById } from '../data/store';
import { wikiUrl } from '../data/wiki';
import { DEFAULT_COUNTRY, countryName, isEuro } from '../domain/geo';
import { coverPhoto, photoUrl } from '../domain/photos';
import { DIET_LABELS, TAGS, districtLabel } from '../domain/labels';
import type { DietInfo, MenuDietStats } from '../domain/scores';
import { formatDate, label, lang, lt, t, tn } from '../i18n';
import type { MessageKey } from '../i18n/en';
import { DIETS, type Photo } from '../types';
import { Stars, safeUrl } from './common';
import { Icon } from './icons';
import { ActionBar } from './place/ActionBar';
import { CommentsSection } from './place/Comments';
import { HistoryList } from './place/History';
import { MenuSection } from './place/Menu';
import { PhotoGrid } from './place/Photos';
import { RatingsSection } from './place/Ratings';
import { pictureJobs, uploading } from './place/state';
import { contrib } from './contrib/lazy';
import { cuisineText, priceText } from './PlaceCard';
import { back, go, hrefPlaceImport, isDesktop } from './router';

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
  const key = `place:${p.id}`;
  const ratings = ratingsByTarget.value.get(key) ?? [];
  const myRating = ratings.find((r) => r.userId === me.value?.id)?.overall ?? null;
  const photos = (photosByTarget.value.get(key) ?? []).slice().sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const cover = coverPhoto(photos);
  const coverSource = safeUrl(cover?.source);
  const changes = historyByTarget.value.get(key) ?? [];
  const country = info.country;
  const address = [p.address, [p.postcode, p.city].filter(Boolean).join(' '), country !== DEFAULT_COUNTRY ? countryName(country, lang.value) : '']
    .filter(Boolean)
    .join(', ');
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name}, ${address}`)}`;
  const website = safeUrl(p.website);
  const note = lt(p.note);
  const hours = lt(p.hours);
  const creator = p.createdBy ? userById.value.get(p.createdBy)?.name : undefined;

  return (
    <article class="detail">
      <TopBar />
      {cover && (
        <figure class="detail-hero">
          <img src={photoUrl(cover, 960) ?? ''} alt="" width={cover.width} height={cover.height} decoding="async" referrerpolicy="no-referrer" />
          {coverSource && (
            <figcaption>
              <a href={coverSource} target="_blank" rel="noopener noreferrer">
                {t('photos.source', { host: new URL(coverSource).hostname.replace(/^www\./, '') })}
              </a>
            </figcaption>
          )}
        </figure>
      )}
      <header class="detail-head">
        <h1>{p.name}</h1>
        <p class="detail-sub">{cuisineText(info)}</p>
        <div class="detail-facts">
          {p.priceLevel ? (
            <span class="fact" title={t('place.price')}>
              <strong class="price">{priceText(p.priceLevel, country)}</strong>
              {isEuro(country) ? ` ${t(`place.priceRange.${p.priceLevel}` as MessageKey)}` : ''}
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

      <ActionBar placeId={p.id} myRating={myRating} />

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
          {p.wiki && (
            <a class="btn" href={wikiUrl(p.wiki)} target="_blank" rel="noopener noreferrer">
              <Icon name="external" /> Wikipedia
            </a>
          )}
          {!isDesktop.value && p.lat != null && (
            <button type="button" class="btn" onClick={() => go('#/')}>
              <Icon name="pin" /> {t('place.showOnMap')}
            </button>
          )}
        </div>
        <p class="address">{address}</p>
        {hours && (
          <p class="hours">
            <Icon name="clock" size={16} /> <span>{hours}</span>
          </p>
        )}
        <button
          type="button"
          class="link-btn ai-update"
          onClick={() => {
            if (requireSignIn('signin.reason.edit')) go(hrefPlaceImport(p.id));
          }}
        >
          <Icon name="magic" size={16} /> {t('import.button')}
        </button>
      </section>

      <PhotoSection photos={photos} uploadKey={key} placeId={p.id} canSearch={!!website || !!p.wiki} wiki={p.wiki} />

      <section class="detail-section">
        <h2>{t('place.ratings')}</h2>
        <RatingsSection rating={info.rating} ratings={ratings} />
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

      <MenuSection info={info} />

      <section class="detail-section" id="comments">
        <h2>{t('place.comments')}</h2>
        <CommentsSection targetType="place" targetId={p.id} />
      </section>

      <footer class="detail-foot muted">
        {p.createdBy ? (
          <span>{t('place.addedBy', { date: formatDate(p.createdAt), name: creator ?? t('common.formerMember') })}</span>
        ) : (
          <span>{t('place.fromStartList')}</span>
        )}
        {p.updatedAt && p.updatedAt !== p.createdAt && <span>{t('place.infoUpdated', { date: formatDate(p.updatedAt) })}</span>}
        <HistoryList entries={changes} country={country} />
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

function PhotoSection(props: { photos: Photo[]; uploadKey: string; placeId: string; canSearch: boolean; wiki?: string }) {
  const { photos, uploadKey } = props;
  const busy = uploading.value?.targetKey === uploadKey;
  const searching = pictureJobs.value.has(props.placeId);
  return (
    <section class="detail-section">
      <h2>{t('place.photos')}</h2>
      {photos.length || busy || searching ? null : <p class="muted">{t('photos.none')}</p>}
      <PhotoGrid photos={photos} uploadKey={uploadKey} />
      {searching ? (
        <p class="muted small web-picture-status" role="status">
          <span class="spinner" aria-hidden="true" /> {t('pictures.searching')}
        </p>
      ) : (
        props.canSearch &&
        !busy && (
          <button
            type="button"
            class="link-btn web-picture-btn"
            onClick={() => {
              if (!requireSignIn('signin.reason.photo')) return;
              void contrib.get().then((m) => m.importPictures(props.placeId, { wiki: props.wiki, scan: true }));
            }}
          >
            {t('pictures.button')}
          </button>
        )
      )}
    </section>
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
