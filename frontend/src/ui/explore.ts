import { computed } from '@preact/signals';
import { minute } from '../data/clock';
import { savedSet } from '../data/session';
import { filters, here, placeInfos, search, sortMode } from '../data/store';
import { matchesFilters, matchesSearch, sortInfos } from '../domain/filters';
import { lang } from '../i18n';

/** Places after search and filters, sorted – shared by list and map. */
export const visibleInfos = computed(() => {
  const q = search.value.trim();
  const f = filters.value;
  const saved = savedSet.value;
  const now = f.openNow ? minute.value : new Date(); // the list follows the clock only while "open now" is on
  const matched = placeInfos.value.filter((i) => matchesFilters(i, f, saved, now) && (!q || matchesSearch(i, q)));
  const mode = here.value ? 'distance' : sortMode.value;
  return sortInfos(matched, mode, here.value, lang.value === 'de' ? 'de-AT' : 'en-GB');
});

export function locateMe(onError: (msg: string) => void): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      onError('unavailable');
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        here.value = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        resolve(here.value);
      },
      () => {
        onError('unavailable');
        resolve(null);
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 },
    );
  });
}
