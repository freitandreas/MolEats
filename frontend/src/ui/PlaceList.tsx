import { useState } from 'preact/hooks';
import { requireSignIn } from '../data/session';
import { dataReady, here, search, sortMode } from '../data/store';
import { dishHits } from '../domain/dishes';
import type { SortMode } from '../domain/filters';
import { t, tn } from '../i18n';
import { visibleInfos, locateMe } from './explore';
import { Icon } from './icons';
import { PlaceCard } from './PlaceCard';
import { go, hrefPlace } from './router';

export function PlaceList() {
  const infos = visibleInfos.value;
  const query = search.value.trim();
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
        <AddButton />
      </div>
      {locError && <p class="notice">{locError}</p>}
      {!dataReady.value ? (
        <p class="empty">{t('common.loading')}</p>
      ) : infos.length === 0 ? (
        <div class="empty">
          <p>{t('list.empty')}</p>
          {search.value.trim() && (
            <p>
              {t('list.missing')} <AddButton text />
            </p>
          )}
        </div>
      ) : (
        <ul class="cards">
          {infos.map((info) => (
            <li key={info.place.id}>
              <PlaceCard
                info={info}
                dishes={query ? dishHits(info.place.name, info.dishes, query) : undefined}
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

/** Opens the add page; visitors are asked to sign in first. */
export function AddButton({ text, floating }: { text?: boolean; floating?: boolean }) {
  const open = () => {
    if (requireSignIn('signin.reason.add')) go('#/add');
  };
  if (text) {
    return (
      <button type="button" class="link-btn" onClick={open}>
        {t('list.addIt')}
      </button>
    );
  }
  return (
    <button type="button" class={floating ? 'icon-btn floating' : 'btn btn-sm add-btn'} onClick={open} aria-label={t('editor.addTitle')} title={t('editor.addTitle')}>
      <Icon name="plus" size={18} />
      {!floating && <span>{t('list.add')}</span>}
    </button>
  );
}
