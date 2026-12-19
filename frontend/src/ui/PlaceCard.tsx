import { lens } from '../data/store';
import { CUISINES, DIET_LABELS, TAGS, districtLabel } from '../domain/labels';
import type { PlaceInfo } from '../domain/places';
import { formatNumber, label, t } from '../i18n';
import type { Diet } from '../types';
import { scoreClass } from './common';
import { hrefPlace } from './router';

export const priceText = (level: number | undefined) => (level ? '€'.repeat(level) : '');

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

export function PlaceCard({ info, onOpen }: { info: PlaceInfo; onOpen?: () => void }) {
  const p = info.place;
  const vegan = info.diets.vegan.combined;
  return (
    <a
      class="card"
      href={hrefPlace(p.id)}
      onClick={(e) => {
        if (!onOpen || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onOpen();
      }}
    >
      <div class="card-top">
        <h3 class="card-title">{p.name}</h3>
        <ScoreBadge info={info} />
      </div>
      <div class="card-sub">{cuisineText(info)}</div>
      <div class="card-meta">
        {p.priceLevel ? <span class="price">{priceText(p.priceLevel)}</span> : null}
        {info.district ? <span>{districtLabel(info.district)}</span> : null}
        {lens.value === 'rating' && vegan !== null ? (
          <span class="diet-mini">
            {label(DIET_LABELS, 'vegan')} {'★'.repeat(Math.round(vegan))}
          </span>
        ) : null}
      </div>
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
