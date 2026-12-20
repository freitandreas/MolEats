import { useMemo, useState } from 'preact/hooks';
import { addPlan, addShop, kitchen, kitchenSettings } from '../../data/kitchen';
import { savedSet } from '../../data/session';
import { recipeInfoById, recipeInfos } from '../../data/store';
import { addDays, dayDate, haveFrom, isoDay, live, MEAL_SLOTS, onList, shoppingFromPlan, type MealSlot, type PlanEntry, type ShopDraft } from '../../domain/kitchen';
import { recipeMatches, sortRecipes, textIn } from '../../domain/recipes';
import { formatDay, lang, lt, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { Sheet } from '../common';
import { showNotice } from '../notice';
import { amountText } from './parts';

export const slotLabel = (s: MealSlot) => t(`plan.slot.${s}` as MessageKey);

/** A good default meal for now: breakfast in the morning, lunch around noon, else dinner. */
function slotNow(): MealSlot {
  const h = new Date().getHours();
  return h < 10 ? 'breakfast' : h < 14 ? 'lunch' : 'dinner';
}

/**
 * Adds a meal to the week plan: from the plan (day fixed, choose a recipe or write something) or from a
 * recipe (recipe fixed, choose the day).
 */
export function PlanSheet(props: { date?: string; recipeId?: string; servings?: number; onClose: () => void }) {
  const l = lang.value;
  const today = isoDay(new Date());
  const [date, setDate] = useState(props.date ?? today);
  const [slot, setSlot] = useState<MealSlot>(slotNow());
  const [recipeId, setRecipeId] = useState(props.recipeId ?? '');
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const info = recipeId ? recipeInfoById.value.get(recipeId) : undefined;
  const [servings, setServings] = useState(props.servings ?? info?.data?.servings ?? 2);
  const saved = savedSet.value;

  const hits = useMemo(() => {
    const q = query.trim();
    const list = sortRecipes(recipeInfos.value.filter((i) => !q || recipeMatches(i, q)));
    return [...list.filter((i) => saved.has(`recipe:${i.recipe.id}`)), ...list.filter((i) => !saved.has(`recipe:${i.recipe.id}`))].slice(0, 8);
  }, [query, recipeInfos.value, saved]);

  const choose = (id: string) => {
    setRecipeId(id);
    setText('');
    setServings(recipeInfoById.value.get(id)?.data?.servings ?? servings);
  };
  const canAdd = !!(recipeId || text.trim());
  const add = () => {
    if (!canAdd) return;
    addPlan(recipeId ? { date, slot, recipeId, title: textIn(info?.recipe.title, l).slice(0, 120), servings } : { date, slot, title: text.trim().slice(0, 120) });
    showNotice(t('plan.added', { day: formatDay(dayDate(date)) }));
    props.onClose();
  };
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  if (props.date && !days.includes(props.date)) days.unshift(props.date);

  return (
    <Sheet
      open
      onClose={props.onClose}
      title={props.recipeId && info ? t('plan.planRecipe', { title: lt(info.recipe.title) }) : t('plan.addTitle', { day: formatDay(dayDate(date), true) })}
      footer={
        <button type="button" class="btn btn-primary" disabled={!canAdd} onClick={add}>
          {t('plan.add')}
        </button>
      }
    >
      <div class="form plan-form">
        {props.recipeId && (
          <label class="select field">
            <span>{t('plan.day')}</span>
            <select value={date} onChange={(e) => setDate(e.currentTarget.value)}>
              {days.map((d) => (
                <option key={d} value={d}>
                  {d === today ? `${t('plan.today')} · ` : ''}
                  {formatDay(dayDate(d), true)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div class="field">
          <span>{t('plan.meal')}</span>
          <div class="segmented" role="group" aria-label={t('plan.meal')}>
            {MEAL_SLOTS.map((s) => (
              <button key={s} type="button" class={slot === s ? 'active' : ''} aria-pressed={slot === s} onClick={() => setSlot(s)}>
                {slotLabel(s)}
              </button>
            ))}
          </div>
        </div>
        {!props.recipeId && (
          <div class="field">
            <span>{t('plan.recipe')}</span>
            <input type="search" value={query} placeholder={t('plan.findRecipe')} autoComplete="off" onInput={(e) => setQuery(e.currentTarget.value)} />
            <ul class="pick-list" role="listbox" aria-label={t('plan.recipe')}>
              {hits.map((i) => (
                <li key={i.recipe.id}>
                  <button type="button" role="option" aria-selected={recipeId === i.recipe.id} class={recipeId === i.recipe.id ? 'active' : ''} onClick={() => choose(i.recipe.id)}>
                    {lt(i.recipe.title)}
                  </button>
                </li>
              ))}
              {!hits.length && <li class="muted small">{t('recipes.noMatch')}</li>}
            </ul>
            <label class="field">
              <span>{t('plan.other')}</span>
              <input
                type="text"
                maxLength={120}
                value={text}
                placeholder={t('plan.otherHint')}
                onInput={(e) => {
                  setText(e.currentTarget.value);
                  if (e.currentTarget.value.trim()) setRecipeId('');
                }}
              />
            </label>
          </div>
        )}
        {recipeId && (
          <div class="field-inline">
            <span>{t('recipe.servings')}</span>
            <div class="stepper" role="group" aria-label={t('recipe.servings')}>
              <button type="button" class="icon-btn" disabled={servings <= 1} onClick={() => setServings(servings - 1)} aria-label={t('recipe.fewer')}>
                −
              </button>
              <span aria-live="polite">{servings}</span>
              <button type="button" class="icon-btn" disabled={servings >= 100} onClick={() => setServings(servings + 1)} aria-label={t('recipe.more')}>
                +
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Drafts for one recipe at a number of servings (the recipe page's "add to shopping list"). */
export function recipeDrafts(recipeId: string, servings: number): ShopDraft[] {
  const entry: PlanEntry = { id: 'x', at: 0, date: '', slot: 'dinner', recipeId, servings };
  const have = haveFrom(live(kitchen.value.pantry), kitchenSettings.value.basics);
  return shoppingFromPlan([entry], (id) => recipeInfoById.value.get(id)?.data ?? null, have, lang.value);
}

/** Preview before adding ingredients to the shopping list: what you have or already listed starts unticked. */
export function ShopSheet({ title, drafts, onClose }: { title: string; drafts: ShopDraft[]; onClose: () => void }) {
  const shop = live(kitchen.value.shop);
  const listed = (d: ShopDraft) => onList(shop, d);
  const [picked, setPicked] = useState(() => new Set(drafts.filter((d) => !d.have && !listed(d)).map((d) => d.key)));
  const toggle = (key: string) => {
    const next = new Set(picked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setPicked(next);
  };
  const add = () => {
    const items = drafts.filter((d) => picked.has(d.key));
    addShop(items.map((d) => ({ name: d.name, amount: d.amount, unit: d.unit, food: d.food, recipes: d.recipes })));
    showNotice(tn('shop.added', items.length));
    onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <button type="button" class="btn btn-primary" disabled={!picked.size} onClick={add}>
          {tn('shop.addN', picked.size)}
        </button>
      }
    >
      {drafts.length ? (
        <ul class="shop-preview">
          {drafts.map((d) => (
            <li key={d.key}>
              <label class="check">
                <input type="checkbox" checked={picked.has(d.key)} onChange={() => toggle(d.key)} />
                <span class="amount">{d.amount != null ? amountText(d.amount, d.unit) : ''}</span>
                <span class="what">{d.name}</span>
                {listed(d) ? <span class="chip chip-sm">{t('shop.alreadyListed')}</span> : d.have ? <span class="chip chip-sm">{t('shop.atHome')}</span> : null}
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p class="muted">{t('shop.nothingPlanned')}</p>
      )}
    </Sheet>
  );
}
