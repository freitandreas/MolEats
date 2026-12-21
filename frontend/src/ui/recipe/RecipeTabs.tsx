import { deviceSync, deviceSyncStatus } from '../../data/deviceSettings';
import { kitchen } from '../../data/kitchen';
import { me } from '../../data/session';
import { live } from '../../domain/kitchen';
import { formatRelative, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { Icon, type IconName } from '../icons';
import { route } from '../router';

const TABS: { route: string; href: string; icon: IconName; label: MessageKey; title: MessageKey }[] = [
  { route: 'recipes', href: '#/recipes', icon: 'dish', label: 'kitchen.tab.recipes', title: 'recipes.title' },
  { route: 'cook', href: '#/recipes/cook', icon: 'pot', label: 'kitchen.tab.cook', title: 'cook.title' },
  { route: 'plan', href: '#/recipes/plan', icon: 'calendar', label: 'kitchen.tab.plan', title: 'plan.title' },
  { route: 'shopping', href: '#/recipes/shopping', icon: 'cart', label: 'kitchen.tab.shopping', title: 'shop.title' },
  { route: 'prices', href: '#/recipes/prices', icon: 'tag', label: 'kitchen.tab.prices', title: 'prices.title' },
];

/** Recipes · What can I cook · Week plan · Shopping list · Prices. */
export function RecipeTabs() {
  const now = route.value.name;
  const open = live(kitchen.value.shop).filter((s) => !s.done).length;
  return (
    <nav class="recipe-tabs" aria-label={t('kitchen.tabs')}>
      {TABS.map((tab) => (
        <a key={tab.route} href={tab.href} class={now === tab.route ? 'active' : ''} aria-current={now === tab.route ? 'page' : undefined} title={t(tab.title)}>
          <Icon name={tab.icon} size={18} />
          <span>{t(tab.label)}</span>
          {tab.route === 'shopping' && open > 0 && <span class="tab-count">{open}</span>}
        </a>
      ))}
    </nav>
  );
}

/** Where the page's data lives: only here, or synced with the member's other devices. */
export function KitchenNote() {
  const s = deviceSyncStatus.value;
  if (!me.value || !deviceSync.value.enabled) {
    return (
      <p class="kitchen-note muted small">
        <Icon name="shield" size={14} /> {t('kitchen.localOnly')}{' '}
        <a href={me.value ? '#/me' : '#/privacy'}>{t(me.value ? 'kitchen.syncSetup' : 'kitchen.privacy')}</a>
      </p>
    );
  }
  return (
    <p class="kitchen-note muted small">
      <Icon name="shield" size={14} />{' '}
      {s.state === 'error'
        ? t('kitchen.syncError', { msg: s.error ?? '' })
        : s.peers
          ? `${tn('kitchen.syncedWith', s.peers)}${s.at ? ` · ${formatRelative(s.at)}` : ''}`
          : t('kitchen.noPeers')}{' '}
      <a href="#/me">{t('kitchen.devices')}</a>
    </p>
  );
}
