import { computed } from '@preact/signals';
import { minute } from '../data/clock';
import { me, savedSet } from '../data/session';
import { filters, placeInfos, search } from '../data/store';
import { emptyFilters, matchesFilters, matchesSearch, type Filters } from '../domain/filters';
import { CUISINES, DIET_LABELS, TAGS, districtLabel } from '../domain/labels';
import { label, lang, t, tn } from '../i18n';
import { DIETS, type Diet } from '../types';
import { Chip, Sheet } from './common';
import { priceText } from './PlaceCard';

/** Options only for values that exist in the data. */
const options = computed(() => {
  const cuisines = new Set<string>();
  const districts = new Set<number>();
  const tags = new Set<string>();
  const cities = new Map<string, { name: string; country: string; count: number }>();
  let anyMenu = false;
  let withHours = 0;
  for (const i of placeInfos.value) {
    if (i.opening) withHours++;
    i.place.cuisines?.forEach((c) => cuisines.add(c));
    i.place.tags?.forEach((tag) => tags.add(tag));
    if (i.district) districts.add(i.district);
    if (i.menu) anyMenu = true;
    if (i.city) {
      const c = cities.get(i.city);
      if (c) c.count++;
      else cities.set(i.city, { name: i.place.city ?? '', country: i.country, count: 1 });
    }
  }
  const locale = lang.value === 'de' ? 'de-AT' : 'en-GB';
  return {
    cuisines: [...cuisines].sort((a, b) => label(CUISINES, a).localeCompare(label(CUISINES, b), locale)),
    cities: [...cities.entries()].sort((a, b) => b[1].count - a[1].count || a[1].name.localeCompare(b[1].name, locale)),
    districts: [...districts].sort((a, b) => a - b),
    tags: [...tags].sort((a, b) => label(TAGS, a).localeCompare(label(TAGS, b), locale)),
    anyMenu,
    withHours,
  };
});

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function FilterSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const f = filters.value;
  const set = (patch: Partial<Filters>) => (filters.value = { ...f, ...patch });
  const o = options.value;
  const q = search.value.trim();
  const countriesInView = new Set(f.cities.map((c) => c.split('|')[0]));
  const priceCountry = countriesInView.size === 1 ? [...countriesInView][0] : undefined;
  const saved = savedSet.value;
  const now = minute.value;
  const count = placeInfos.value.filter((i) => matchesFilters(i, f, saved, now) && (!q || matchesSearch(i, q))).length;
  // Districts only make sense while Vienna is in view.
  const viennaInView = !f.cities.length || f.cities.some((c) => /^AT\|(Wien|Vienna)$/i.test(c));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('filters.title')}
      footer={
        <>
          <button type="button" class="btn btn-ghost" onClick={() => (filters.value = emptyFilters())}>
            {t('filters.reset')}
          </button>
          <button type="button" class="btn btn-primary" onClick={onClose}>
            {tn('filters.show', count)}
          </button>
        </>
      }
    >
      <fieldset class="filter-group">
        <legend>{t('filters.diet')}</legend>
        <div class="chips">
          {DIETS.map((d: Diet) => (
            <Chip key={d} active={f.diets.includes(d)} onClick={() => set({ diets: toggle(f.diets, d) })}>
              {label(DIET_LABELS, d)}
            </Chip>
          ))}
        </div>
        {f.diets.length > 0 && (
          <div class="chips chips-inline">
            <span class="muted">{t('filters.dietMin')}</span>
            {[2, 3, 4, 5].map((n) => (
              <Chip key={n} active={f.dietMin === n} onClick={() => set({ dietMin: n })}>
                {'★'.repeat(n)}
              </Chip>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset class="filter-group">
        <legend>{t('filters.cuisine')}</legend>
        <div class="chips">
          {o.cuisines.map((c) => (
            <Chip key={c} active={f.cuisines.includes(c)} onClick={() => set({ cuisines: toggle(f.cuisines, c) })}>
              {label(CUISINES, c)}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset class="filter-group">
        <legend>{t('filters.price')}</legend>
        <div class="chips">
          {[1, 2, 3, 4].map((n) => (
            <Chip key={n} active={f.prices.includes(n)} onClick={() => set({ prices: toggle(f.prices, n) })}>
              {priceText(n, priceCountry)}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset class="filter-group">
        <legend>{t('filters.rating')}</legend>
        <div class="chips">
          {[0, 3, 4, 4.5].map((n) => (
            <Chip key={n} active={f.minRating === n} onClick={() => set({ minRating: n })}>
              {n === 0 ? t('filters.any') : `★ ${n}+`}
            </Chip>
          ))}
        </div>
      </fieldset>

      {o.cities.length > 1 && (
        <fieldset class="filter-group">
          <legend>{t('filters.city')}</legend>
          <div class="chips">
            {o.cities.map(([key, c]) => (
              <Chip key={key} active={f.cities.includes(key)} onClick={() => set({ cities: toggle(f.cities, key), districts: [] })}>
                {c.name}
                <span class="chip-count">{c.count}</span>
              </Chip>
            ))}
          </div>
        </fieldset>
      )}

      {viennaInView && o.districts.length > 0 && (
        <fieldset class="filter-group">
          <legend>{t('filters.district')}</legend>
          <div class="chips">
            {o.districts.map((d) => (
              <Chip key={d} active={f.districts.includes(d)} onClick={() => set({ districts: toggle(f.districts, d) })}>
                {districtLabel(d)}
              </Chip>
            ))}
          </div>
        </fieldset>
      )}

      {o.tags.length > 0 && (
        <fieldset class="filter-group">
          <legend>{t('filters.tags')}</legend>
          <div class="chips">
            {o.tags.map((tag) => (
              <Chip key={tag} active={f.tags.includes(tag)} onClick={() => set({ tags: toggle(f.tags, tag) })}>
                {label(TAGS, tag)}
              </Chip>
            ))}
          </div>
        </fieldset>
      )}

      {o.withHours > 0 && (
        <label class="check">
          <input type="checkbox" checked={f.openNow} onChange={(e) => set({ openNow: e.currentTarget.checked })} />
          {t('filters.openNow')} <span class="muted small">{tn('filters.openNowKnown', o.withHours)}</span>
        </label>
      )}

      {me.value && (
        <label class="check">
          <input type="checkbox" checked={f.savedOnly} onChange={(e) => set({ savedOnly: e.currentTarget.checked })} />
          {t('filters.savedOnly')}
        </label>
      )}

      {o.anyMenu && (
        <label class="check">
          <input type="checkbox" checked={f.hasMenu} onChange={(e) => set({ hasMenu: e.currentTarget.checked })} />
          {t('filters.hasMenu')}
        </label>
      )}
    </Sheet>
  );
}
