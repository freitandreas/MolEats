import { lens, photosByTarget } from '../data/store';
import { priceSymbol } from '../domain/geo';
import { CUISINES, DIET_LABELS, TAGS, districtLabel } from '../domain/labels';
import { coverPhoto, photoUrl } from '../domain/photos';
import type { PlaceInfo } from '../domain/places';
import { formatNumber, label, lt, t } from '../i18n';
import type { Diet, Dish } from '../types';
import { savedSet } from '../data/session';
import { scoreClass } from './common';
import { Icon } from './icons';
import { OpenMark } from './openingHours';
import { hrefPlace } from './router';

/** Price level in the local currency's symbol: "€€", "££", "¥¥". */
export const priceText = (level: number | undefined, country?: string) => (level ? priceSymbol(country).repeat(level) : '');

/** Vienna district, or the city elsewhere. */
export const whereText = (info: PlaceInfo) => (info.district ? districtLabel(info.district) : (info.place.city ?? ''));

export function cuisineText(info: PlaceInfo): string {
  const names = (info.place.cuisines ?? []).map((c) => label(CUISINES, c)).join(' / ');
  return [names, info.place.cuisineDetail].filter(Boolean).join(' · ');
}

/** Rating badge, or the selected diet's score when the map/list lens is a diet. */
export function ScoreBadge({ info }: { info: PlaceInfo }) {
  const l = lens.value;
  if (l !== 'rating') {
    const d = info.diets[l as Diet];
    const v = d.combined;
    return (
      <span class={`badge ${scoreClass(v)}`} title={label(DIET_LABELS, l)}>
        <span class="badge-label">{label(DIET_LABELS, l)}</span> {v === null ? '–' : `★ ${formatNumber(v)}`}
      </span>
    );
  }
  const r = info.rating;
  return (
    <span class={`badge ${scoreClass(r.overall)}`} title={r.overall === null ? t('rating.none') : undefined}>
      {r.overall === null ? '★ –' : `★ ${formatNumber(r.overall)}`}
    </span>
  );
}

export function PlaceCard({ info, onOpen, dishes }: { info: PlaceInfo; onOpen?: () => void; dishes?: Dish[] }) {
  const p = info.place;
  const vegan = info.diets.vegan.combined;
  const saved = savedSet.value.has(`place:${p.id}`);
  const cover = coverPhoto(photosByTarget.value.get(`place:${p.id}`) ?? []);
  return (
    <a
      class={`card${cover ? ' has-thumb' : ''}`}
      href={hrefPlace(p.id)}
      onClick={(e) => {
        if (!onOpen || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onOpen();
      }}
    >
      {cover && <img class="card-thumb" src={photoUrl(cover, 256) ?? ''} alt="" width={72} height={72} loading="lazy" decoding="async" referrerpolicy="no-referrer" />}
      <div class="card-top">
        <h3 class="card-title">{p.name}</h3>
        <ScoreBadge info={info} />
      </div>
      <div class="card-sub">{cuisineText(info)}</div>
      <div class="card-meta">
        {p.priceLevel ? <span class="price">{priceText(p.priceLevel, info.country)}</span> : null}
        {whereText(info) ? <span>{whereText(info)}</span> : null}
        <OpenMark info={info} />
        {saved ? <span class="saved-mark" title={t('save.saved')}><Icon name="bookmark" size={14} /></span> : null}
        {lens.value === 'rating' && vegan !== null ? (
          <span class="diet-mini">
            {label(DIET_LABELS, 'vegan')} {'★'.repeat(Math.round(vegan))}
          </span>
        ) : null}
      </div>
      {dishes?.length ? (
        <p class="card-dishes">
          <Icon name="dish" size={14} /> {dishes.map((d) => lt(d.name) || d.nameOrig).join(' · ')}
        </p>
      ) : null}
      {p.tags?.length ? (
        <div class="card-tags">
          {p.tags.map((tag) => (
            <span class="chip chip-sm" key={tag}>
              {label(TAGS, tag)}
            </span>
          ))}
        </div>
      ) : null}
    </a>
  );
}
