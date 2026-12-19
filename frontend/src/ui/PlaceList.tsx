import { useState } from 'preact/hooks';
import { dataReady, here, sortMode } from '../data/store';
import type { SortMode } from '../domain/filters';
import { t, tn } from '../i18n';
import { visibleInfos, locateMe } from './explore';
import { PlaceCard } from './PlaceCard';
import { go, hrefPlace } from './router';

export function PlaceList() {
  const infos = visibleInfos.value;
  const [locError, setLocError] = useState('');

  const onSort = (value: string) => {
    if (value === 'distance') {
      setLocError('');
      void locateMe(() => setLocError(t('nearMe.unavailable')));
    } else {
      here.value = null;
      sortMode.value = value as SortMode;
    }
  };

  return (
    <div class="list">
      <div class="list-head">
        <span class="count" aria-live="polite">
          {tn('list.count', infos.length)}
        </span>
        <label class="select">
          <span class="visually-hidden">{t('sort.label')}</span>
          <select value={here.value ? 'distance' : sortMode.value} onChange={(e) => onSort(e.currentTarget.value)}>
            <option value="rating">{t('sort.rating')}</option>
            <option value="name">{t('sort.name')}</option>
            <option value="distance">{t('sort.distance')}</option>
          </select>
        </label>
      </div>
      {locError && <p class="notice">{locError}</p>}
      {!dataReady.value ? (
        <p class="empty">{t('common.loading')}</p>
      ) : infos.length === 0 ? (
        <p class="empty">{t('list.empty')}</p>
      ) : (
        <ul class="cards">
          {infos.map((info) => (
            <li key={info.place.id}>
              <PlaceCard
                info={info}
                onOpen={() => {
                  go(hrefPlace(info.place.id));
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
