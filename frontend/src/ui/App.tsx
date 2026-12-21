import { useEffect, useState } from 'preact/hooks';
import { me, requireSignIn, sessionEnded, signInRequest } from '../data/session';
import { refused, waiting } from '../data/outbox';
import { filters, search, syncError, syncState } from '../data/store';
import { activeFilterCount } from '../domain/filters';
import { t } from '../i18n';
import { applyUpdate, needRefresh } from '../pwa';
import { FilterSheet } from './FilterSheet';
import { Icon } from './icons';
import { OutboxPill } from './Outbox';
import { MapView } from './MapView';
import { MoreSheet } from './MoreSheet';
import { PlaceDetail } from './PlaceDetail';
import { PlaceList } from './PlaceList';
import { go, KITCHEN_ROUTES, RECIPE_ROUTES, route } from './router';
import { Avatar } from './account/Avatar';
import { accountPages } from './account/lazy';
import { contrib } from './contrib/lazy';
import { dishChunk } from './dish/lazy';
import { pricesChunk } from './prices/lazy';
import { recipeChunk } from './recipe/lazy';
import { ratingTarget } from './place/state';
import { notice, showNotice } from './notice';
import { deviceSync, keepQuestion } from '../data/deviceSettings';
import { feedbackRequest } from './feedback';
import { PrivacyBanner } from './PrivacyBanner';
import { syncChunk } from './sync/lazy';
import { tourChunk } from './tour/lazy';
import { tourOpen } from './tour/state';
import { unreadCount } from '../data/notify';
import { TourOffer } from './tour/TourOffer';

export function App() {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const r = route.value;
  const nFilters = activeFilterCount(filters.value);
  const browsing = r.name === 'map' || r.name === 'list';
  const recipes = RECIPE_ROUTES.has(r.name);

  // Week plan, shopping list and pantry sync between the member's devices (lazy chunk, after startup).
  const syncOn = !!me.value && deviceSync.value.enabled;
  useEffect(() => {
    if (!syncOn) return;
    const timer = setTimeout(() => void syncChunk.get().then((m) => m.startDeviceSync()).catch(() => {}), 1500);
    return () => clearTimeout(timer);
  }, [syncOn]);

  useEffect(() => {
    if (sessionEnded.value) {
      showNotice(t('signin.ended'), 'error', 8000);
      sessionEnded.value = false;
    }
  }, [sessionEnded.value]);

  return (
    <div class={`app${r.name === 'cooking' ? ' is-cooking' : ''}`}>
      <header class="topbar">
        <a class="brand" href="#/" aria-label="MolEats">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="28" height="28" />
          <span class="brand-name">MolEats</span>
        </a>
        <nav class="sections" aria-label={t('sections.label')}>
          <a href="#/list" class={recipes ? '' : 'active'} aria-current={recipes ? undefined : 'page'}>
            {t('sections.places')}
          </a>
          <a href="#/recipes" class={recipes ? 'active' : ''} aria-current={recipes ? 'page' : undefined}>
            {t('view.recipes')}
          </a>
        </nav>
        <div class="searchbox">
          <Icon name="search" size={18} />
          <input
            type="search"
            value={search.value}
            onInput={(e) => {
              search.value = e.currentTarget.value;
              const now = route.value.name;
              if (RECIPE_ROUTES.has(now)) {
                if (now !== 'recipes') go('#/recipes');
              } else if (now !== 'map' && now !== 'list') go('#/list');
            }}
            placeholder={t(recipes ? 'search.placeholderRecipes' : 'search.placeholder')}
            aria-label={t(recipes ? 'search.placeholderRecipes' : 'search.placeholder')}
            enterKeyHint="search"
            autoComplete="off"
          />
        </div>
        {!recipes && (
          <button type="button" class="icon-btn filter-btn" onClick={() => setFiltersOpen(true)} aria-label={t('filters.open')}>
            <Icon name="filter" />
            {nFilters > 0 && <span class="dot-count">{nFilters}</span>}
          </button>
        )}
        <BellButton />
        <button type="button" class="icon-btn more-btn" onClick={() => setMoreOpen(true)} aria-label={t('more.open')}>
          <Icon name="more" />
        </button>
        <AccountButton />
      </header>

      <main class={`main view-${r.name}${recipes ? ' is-recipes' : ''}`}>
        <section class="panel" aria-label={browsing ? t('view.list') : KITCHEN_ROUTES.has(r.name) ? t('view.recipes') : undefined}>
          <Panel />
        </section>
        <MapView />
      </main>

      {(browsing || KITCHEN_ROUTES.has(r.name)) && (
        <nav class="viewswitch" aria-label={t('sections.label')}>
          <a href="#/" class={r.name === 'map' ? 'active' : ''} aria-current={r.name === 'map' ? 'page' : undefined}>
            <Icon name="map" size={18} /> {t('view.map')}
          </a>
          <a href="#/list" class={r.name === 'list' ? 'active' : ''} aria-current={r.name === 'list' ? 'page' : undefined}>
            <Icon name="list" size={18} /> {t('view.list')}
          </a>
          <a href="#/recipes" class={KITCHEN_ROUTES.has(r.name) ? 'active' : ''} aria-current={KITCHEN_ROUTES.has(r.name) ? 'page' : undefined}>
            <Icon name="dish" size={18} /> {t('view.recipes')}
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
      {feedbackRequest.value && <contrib.With quiet render={(c) => <c.FeedbackSheet />} />}
      {keepQuestion.value && me.value && <syncChunk.With quiet render={(s) => <s.KeepConsentSheet />} />}
      <PrivacyBanner />
      <TourOffer />
      {tourOpen.value && <tourChunk.With quiet render={(m) => <m.Tour />} />}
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
    case 'recipes':
      return <recipeChunk.With render={(m) => <m.RecipeList />} />;
    case 'cook':
      return <recipeChunk.With render={(m) => <m.CookPage />} />;
    case 'plan':
      return <recipeChunk.With render={(m) => <m.PlanPage />} />;
    case 'shopping':
      return <recipeChunk.With render={(m) => <m.ShoppingPage />} />;
    case 'prices':
      return <pricesChunk.With render={(m) => <m.PricesPage />} />;
    case 'receiptNew':
      return <pricesChunk.With render={(m) => <m.ReceiptNewPage key="receipt" source="receipt" />} />;
    case 'shelfNew':
      return <pricesChunk.With render={(m) => <m.ReceiptNewPage key="shelf" source="shelf" />} />;
    case 'receipt':
      return <pricesChunk.With render={(m) => <m.ReceiptPage id={r.id} />} />;
    case 'product':
      return <pricesChunk.With render={(m) => <m.ProductPage id={r.id} />} />;
    case 'chain':
      return <pricesChunk.With render={(m) => <m.ChainPage chain={r.id} />} />;
    case 'store':
      return <pricesChunk.With render={(m) => <m.StorePage id={r.id} />} />;
    case 'privacy':
      return <accountPages.With render={(p) => <p.PrivacyPage />} />;
    case 'notifications':
      return <accountPages.With render={(p) => <p.NotificationsPage />} />;
    case 'recipe':
      return <recipeChunk.With render={(m) => <m.RecipePage id={r.id} version={r.version} />} />;
    case 'cooking':
      return <recipeChunk.With render={(m) => <m.CookMode id={r.id} servings={r.servings} />} />;
    case 'recipeNew':
      return <contrib.With render={(c) => <c.RecipeEditorPage mode="new" />} />;
    case 'recipeEdit':
      return <contrib.With render={(c) => <c.RecipeEditorPage mode="edit" id={r.id} />} />;
    case 'recipeVary':
      return <contrib.With render={(c) => <c.RecipeEditorPage mode="vary" id={r.id} />} />;
    default:
      return <PlaceList />;
  }
}

/** Members only: the notification centre, with the number of unread notes. */
function BellButton() {
  if (!me.value) return null;
  const n = unreadCount.value;
  const label = n ? t('notify.openUnread', { n }) : t('notify.open');
  return (
    <a class={`icon-btn bell-btn${route.value.name === 'notifications' ? ' active' : ''}`} href="#/notifications" aria-label={label} title={label}>
      <Icon name="bell" />
      {n > 0 && <span class="dot-count">{n > 99 ? '99+' : n}</span>}
    </a>
  );
}

function AccountButton() {
  const m = me.value;
  if (!m) {
    return (
      <button type="button" class="icon-btn account-btn" onClick={() => requireSignIn()} aria-label={t('account.signIn')} title={t('account.signIn')}>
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
  if (waiting.value.length || refused.value.length) return <OutboxPill />;
  if (s === 'idle') return <OutboxPill />;
  return (
    <div class={`toast toast-${s}`} role="status" aria-live="polite">
      {s === 'syncing' && <span class="spinner" aria-hidden="true" />}
      {s === 'offline' && <Icon name="cloudOff" size={16} />}
      <span>{s === 'syncing' ? t('sync.syncing') : s === 'offline' ? t('sync.offline') : t('sync.error', { msg: syncError.value })}</span>
    </div>
  );
}
