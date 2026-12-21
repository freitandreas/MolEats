import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { kitchen, kitchenSettings, removePlan, updatePlan } from '../../data/kitchen';
import { recipeInfoById } from '../../data/store';
import { addDays, dayDate, haveFrom, isoDay, live, MEAL_SLOTS, shoppingFromPlan, weekDays, weekStart } from '../../domain/kitchen';
import { formatDay, lang, lt, t, tn } from '../../i18n';
import { FeedbackLink } from '../feedback';
import { Icon } from '../icons';
import { hrefRecipe } from '../router';
import { PlanSheet, ShopSheet, slotLabel } from './KitchenSheets';
import { KitchenNote, RecipeTabs } from './RecipeTabs';
import { WeekNutrition } from './WeekNutrition';

/** The week on screen (kept while moving around the app). */
export const planWeek = signal(weekStart(isoDay(new Date())));

export function PlanPage() {
  const start = planWeek.value;
  const days = weekDays(start);
  const today = isoDay(new Date());
  const thisWeek = weekStart(today);
  const entries = live(kitchen.value.plan).filter((e) => e.date >= days[0] && e.date <= days[6]);
  const [adding, setAdding] = useState<string | null>(null);
  const [shopping, setShopping] = useState(false);
  const range = `${formatDay(dayDate(days[0]))} – ${formatDay(dayDate(days[6]))}`;
  const withRecipes = entries.filter((e) => e.recipeId);

  return (
    <div class="list kitchen-page plan-page">
      <RecipeTabs />
      <div class="list-head">
        <h1 class="list-title">{t('plan.title')}</h1>
        <span class="count">{tn('plan.meals', entries.length)}</span>
      </div>
      <KitchenNote />
      <div class="week-nav">
        <button type="button" class="icon-btn" onClick={() => (planWeek.value = addDays(start, -7))} aria-label={t('plan.prevWeek')}>
          <Icon name="back" />
        </button>
        <strong aria-live="polite">{range}</strong>
        <button type="button" class="icon-btn flip" onClick={() => (planWeek.value = addDays(start, 7))} aria-label={t('plan.nextWeek')}>
          <Icon name="back" />
        </button>
        {start !== thisWeek && (
          <button type="button" class="link-btn" onClick={() => (planWeek.value = thisWeek)}>
            {t('plan.thisWeek')}
          </button>
        )}
      </div>

      <ol class="week">
        {days.map((day) => {
          const meals = entries
            .filter((e) => e.date === day)
            .sort((a, b) => MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot) || a.at - b.at);
          return (
            <li key={day} class={`day${day === today ? ' is-today' : ''}${day < today ? ' is-past' : ''}`}>
              <div class="day-head">
                <h3>
                  {formatDay(dayDate(day))}
                  {day === today && <span class="chip chip-sm">{t('plan.today')}</span>}
                </h3>
                <button type="button" class="btn btn-sm btn-ghost" onClick={() => setAdding(day)} aria-label={t('plan.addOn', { day: formatDay(dayDate(day), true) })}>
                  <Icon name="plus" size={16} /> {t('plan.addShort')}
                </button>
              </div>
              {meals.length > 0 && (
                <ul class="meals">
                  {meals.map((e) => {
                    const info = e.recipeId ? recipeInfoById.value.get(e.recipeId) : undefined;
                    const title = info ? lt(info.recipe.title) : e.title || '?';
                    return (
                      <li key={e.id} class="meal">
                        <span class="slot">{slotLabel(e.slot)}</span>
                        <span class="meal-title">
                          {info ? <a href={hrefRecipe(info.recipe.id)}>{title}</a> : <span class={e.recipeId ? 'muted' : ''}>{title}</span>}
                          {e.recipeId && !info && <small class="muted"> · {t('plan.recipeGone')}</small>}
                        </span>
                        {e.recipeId && (
                          <span class="stepper stepper-sm" role="group" aria-label={t('recipe.servings')}>
                            <button type="button" class="icon-btn" disabled={(e.servings ?? 2) <= 1} onClick={() => updatePlan(e.id, { servings: (e.servings ?? 2) - 1 })} aria-label={t('recipe.fewer')}>
                              −
                            </button>
                            <span title={t('recipe.servings')}>{e.servings ?? info?.data?.servings ?? 2}</span>
                            <button type="button" class="icon-btn" disabled={(e.servings ?? 2) >= 100} onClick={() => updatePlan(e.id, { servings: (e.servings ?? 2) + 1 })} aria-label={t('recipe.more')}>
                              +
                            </button>
                          </span>
                        )}
                        <button type="button" class="icon-btn" onClick={() => removePlan(e.id)} aria-label={t('plan.remove', { title })}>
                          <Icon name="close" size={18} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      <div class="detail-section actions">
        <button type="button" class="btn btn-primary" disabled={!withRecipes.length} onClick={() => setShopping(true)}>
          <Icon name="cart" size={18} /> {t('plan.toShopping')}
        </button>
      </div>
      <WeekNutrition entries={entries} days={days} />
      <FeedbackLink area="plan" />

      {adding && <PlanSheet date={adding} onClose={() => setAdding(null)} />}
      {shopping && (
        <ShopSheet
          title={t('plan.shoppingFor', { range })}
          drafts={shoppingFromPlan(
            withRecipes,
            (id) => recipeInfoById.value.get(id)?.data ?? null,
            haveFrom(live(kitchen.value.pantry), kitchenSettings.value.basics),
            lang.value,
          )}
          onClose={() => setShopping(false)}
        />
      )}
    </div>
  );
}
