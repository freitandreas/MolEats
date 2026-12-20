import { useEffect, useState } from 'preact/hooks';
import { me, requireSignIn, sessionEnded, signInRequest } from '../data/session';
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
import { Avatar } from './account/Avatar';
import { accountPages } from './account/lazy';
import { contrib } from './contrib/lazy';
import { dishChunk } from './dish/lazy';
import { ratingTarget } from './place/state';
import { notice, showNotice } from './notice';

export function App() {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const r = route.value;
  const nFilters = activeFilterCount(filters.value);
  const browsing = r.name === 'map' || r.name === 'list';

  useEffect(() => {
    if (sessionEnded.value) {
      showNotice(t('signin.ended'), 'error', 8000);
      sessionEnded.value = false;
    }
  }, [sessionEnded.value]);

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
              if (route.value.name !== 'map' && route.value.name !== 'list') go('#/list');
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
        <AccountButton />
      </header>

      <main class={`main view-${r.name}`}>
        <section class="panel" aria-label={browsing ? t('view.list') : undefined}>
          <Panel />
        </section>
        <MapView />
      </main>

      {browsing && (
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
      <NoticeToast />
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
      {signInRequest.value && <accountPages.With quiet render={(p) => <p.SignInSheet />} />}
      {ratingTarget.value && <contrib.With quiet render={(c) => <c.RatingSheet />} />}
      {r.name === 'dish' && <dishChunk.With quiet render={(d) => <d.DishSheet placeId={r.id} dishKey={r.key} />} />}
    </div>
  );
}

function Panel() {
  const r = route.value;
  switch (r.name) {
    case 'place':
    case 'dish':
      return <PlaceDetail id={r.id} />;
    case 'menu':
      return <contrib.With render={(c) => <c.MenuImportPage id={r.id} scope="menu" />} />;
    case 'import':
      return <contrib.With render={(c) => <c.MenuImportPage id={r.id} scope="place" />} />;
    case 'add':
      return <contrib.With render={(c) => <c.PlaceEditorPage />} />;
    case 'edit':
      return <contrib.With render={(c) => <c.PlaceEditorPage id={r.id} />} />;
    case 'me':
      return <accountPages.With render={(p) => <p.ProfilePage />} />;
    case 'admin':
      return <accountPages.With render={(p) => <p.AdminPage />} />;
    case 'signin':
      return <accountPages.With render={(p) => <p.SignInLinkPage token={r.token} />} />;
    case 'review':
      return <accountPages.With render={(p) => <p.ReviewPage token={r.token} />} />;
    default:
      return <PlaceList />;
  }
}

function AccountButton() {
  const m = me.value;
  if (!m) {
    return (
      <button type="button" class="icon-btn" onClick={() => requireSignIn()} aria-label={t('account.signIn')} title={t('account.signIn')}>
        <Icon name="user" />
      </button>
    );
  }
  return (
    <a class="icon-btn account-btn" href="#/me" aria-label={t('account.open')} title={m.name}>
      <Avatar userId={m.id} name={m.name} photoId={m.avatarPhotoId} size={30} />
    </a>
  );
}

function NoticeToast() {
  const n = notice.value;
  if (!n) return null;
  return (
    <div class={`notice-toast notice-${n.kind}`} role={n.kind === 'error' ? 'alert' : 'status'} key={n.id}>
      {n.text}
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
