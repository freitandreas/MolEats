import { useState } from 'preact/hooks';
import { filters, search, syncError, syncState } from '../data/store';
import { activeFilterCount } from '../domain/filters';
import { t } from '../i18n';
import { applyUpdate, needRefresh } from '../pwa';
import { FilterSheet } from './FilterSheet';
import { Icon } from './icons';
import { MapView } from './MapView';
import { MoreSheet } from './MoreSheet';
import { PlaceDetail } from './PlaceDetail';
import { PlaceList } from './PlaceList';
import { go, route } from './router';

export function App() {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const r = route.value;
  const nFilters = activeFilterCount(filters.value);

  return (
    <div class="app">
      <header class="topbar">
        <a class="brand" href="#/" aria-label="MolEats">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="28" height="28" />
          <span class="brand-name">MolEats</span>
        </a>
        <div class="searchbox">
          <Icon name="search" size={18} />
          <input
            type="search"
            value={search.value}
            onInput={(e) => {
              search.value = e.currentTarget.value;
              if (route.value.name === 'place') go('#/list');
            }}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            enterKeyHint="search"
            autoComplete="off"
          />
        </div>
        <button type="button" class="icon-btn" onClick={() => setFiltersOpen(true)} aria-label={t('filters.open')}>
          <Icon name="filter" />
          {nFilters > 0 && <span class="dot-count">{nFilters}</span>}
        </button>
        <button type="button" class="icon-btn" onClick={() => setMoreOpen(true)} aria-label={t('more.open')}>
          <Icon name="more" />
        </button>
      </header>

      <main class={`main view-${r.name}`}>
        <section class="panel" aria-label={r.name === 'place' ? undefined : t('view.list')}>
          {r.name === 'place' ? <PlaceDetail id={r.id} /> : <PlaceList />}
        </section>
        <MapView />
      </main>

      {r.name !== 'place' && (
        <nav class="viewswitch" aria-label="View">
          <a href="#/" class={r.name === 'map' ? 'active' : ''} aria-current={r.name === 'map' ? 'page' : undefined}>
            <Icon name="map" size={18} /> {t('view.map')}
          </a>
          <a href="#/list" class={r.name === 'list' ? 'active' : ''} aria-current={r.name === 'list' ? 'page' : undefined}>
            <Icon name="list" size={18} /> {t('view.list')}
          </a>
        </nav>
      )}

      <SyncToast />
      {needRefresh.value && (
        <div class="banner" role="status">
          <span>{t('update.available')}</span>
          <button type="button" class="btn btn-primary btn-sm" onClick={applyUpdate}>
            {t('update.reload')}
          </button>
        </div>
      )}

      <FilterSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} />
      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} />
    </div>
  );
}

function SyncToast() {
  const s = syncState.value;
  if (s === 'idle') return null;
  return (
    <div class={`toast toast-${s}`} role="status" aria-live="polite">
      {s === 'syncing' && <span class="spinner" aria-hidden="true" />}
      {s === 'offline' && <Icon name="cloudOff" size={16} />}
      <span>{s === 'syncing' ? t('sync.syncing') : s === 'offline' ? t('sync.offline') : t('sync.error', { msg: syncError.value })}</span>
    </div>
  );
}
