import { useState } from 'preact/hooks';
import { addShop, kitchen, kitchenSettings, removeShop, setShopDone } from '../../data/kitchen';
import { me } from '../../data/session';
import { recipeInfoById } from '../../data/store';
import { haveFrom, isoDay, live, parseShopLine, shoppingFromPlan, shoppingText, weekDays, weekStart, type ShopItem } from '../../domain/kitchen';
import { lang, lt, t, tn } from '../../i18n';
import { CopyButton } from '../copy';
import { FeedbackLink } from '../feedback';
import { Icon } from '../icons';
import { pricesChunk } from '../prices/lazy';
import { hrefRecipe } from '../router';
import { ShopSheet } from './KitchenSheets';
import { amountText } from './parts';
import { planWeek } from './PlanPage';
import { KitchenNote, RecipeTabs } from './RecipeTabs';

export function ShoppingPage() {
  const items = live(kitchen.value.shop);
  const open = items.filter((i) => !i.done).sort((a, b) => a.name.localeCompare(b.name, lang.value));
  const done = items.filter((i) => i.done).sort((a, b) => b.at - a.at);
  const [text, setText] = useState('');
  const [fromPlan, setFromPlan] = useState(false);

  const add = (e: Event) => {
    e.preventDefault();
    const line = text.trim();
    if (!line) return;
    addShop([parseShopLine(line)]);
    setText('');
  };
  const listText = shoppingText(open.map((i) => ({ name: i.name, amount: i.amount != null ? amountText(i.amount, i.unit) : '' })));
  // The week on the plan page, or this week; from today on.
  const start = planWeek.value < weekStart(isoDay(new Date())) ? weekStart(isoDay(new Date())) : planWeek.value;
  const today = isoDay(new Date());
  const planned = live(kitchen.value.plan).filter((p) => p.recipeId && p.date >= today && p.date <= weekDays(start)[6]);

  return (
    <div class="list kitchen-page shopping-page">
      <RecipeTabs />
      <div class="list-head">
        <h1 class="list-title">{t('shop.title')}</h1>
        <span class="count">{tn('shop.open', open.length)}</span>
      </div>
      <KitchenNote />
      <form class="field-row shop-add" onSubmit={add}>
        <input type="text" value={text} maxLength={100} placeholder={t('shop.addHint')} aria-label={t('shop.addHint')} onInput={(e) => setText(e.currentTarget.value)} enterKeyHint="done" />
        <button type="submit" class="btn btn-primary" disabled={!text.trim()}>
          <Icon name="plus" size={18} /> {t('shop.add')}
        </button>
      </form>
      <div class="shop-tools">
        <button type="button" class="btn btn-sm" disabled={!planned.length} onClick={() => setFromPlan(true)}>
          <Icon name="calendar" size={16} /> {t('shop.fromPlan')}
        </button>
        {open.length > 0 && <CopyButton text={listText} label={t('shop.copy')} />}
      </div>

      {open.length ? (
        <ul class="shop-list">
          {open.map((i) => (
            <ShopRow key={i.id} item={i} />
          ))}
        </ul>
      ) : (
        <p class="empty">{items.length ? t('shop.allDone') : t('shop.empty')}</p>
      )}

      {me.value && open.length > 0 && <pricesChunk.With quiet render={(m) => <m.PriceHints items={open} />} />}

      {done.length > 0 && (
        <section class="detail-section">
          <div class="section-head">
            <h2>{t('shop.inCart', { n: done.length })}</h2>
            <button type="button" class="link-btn" onClick={() => removeShop(done.map((i) => i.id))}>
              {t('shop.clearDone')}
            </button>
          </div>
          <ul class="shop-list is-done">
            {done.map((i) => (
              <ShopRow key={i.id} item={i} />
            ))}
          </ul>
        </section>
      )}
      <FeedbackLink area="shopping" />

      {fromPlan && (
        <ShopSheet
          title={t('shop.fromPlan')}
          drafts={shoppingFromPlan(
            planned,
            (id) => recipeInfoById.value.get(id)?.data ?? null,
            haveFrom(live(kitchen.value.pantry), kitchenSettings.value.basics),
            lang.value,
          )}
          onClose={() => setFromPlan(false)}
        />
      )}
    </div>
  );
}

function ShopRow({ item }: { item: ShopItem }) {
  const recipes = (item.recipes ?? []).map((id) => recipeInfoById.value.get(id)).filter((x) => !!x);
  return (
    <li class={`shop-row${item.done ? ' is-done' : ''}`}>
      <label class="check">
        <input type="checkbox" checked={!!item.done} onChange={(e) => setShopDone(item.id, e.currentTarget.checked)} />
        <span class="amount">{item.amount != null ? amountText(item.amount, item.unit) : ''}</span>
        <span class="what">{item.name}</span>
      </label>
      {recipes.length > 0 && (
        <small class="muted shop-for">
          {t('shop.for')}{' '}
          {recipes.map((r, i) => (
            <span key={r.recipe.id}>
              {i > 0 && ', '}
              <a href={hrefRecipe(r.recipe.id)}>{lt(r.recipe.title)}</a>
            </span>
          ))}
        </small>
      )}
      <button type="button" class="icon-btn" onClick={() => removeShop([item.id])} aria-label={t('shop.remove', { name: item.name })}>
        <Icon name="close" size={18} />
      </button>
    </li>
  );
}
