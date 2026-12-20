import { DIET_LABELS, RECIPE_COURSE_LABELS, UNIT_LABELS } from '../../domain/labels';
import type { RecipeChange } from '../../domain/recipeDiff';
import { formatAmount, scaled } from '../../domain/recipes';
import { label, lang, lt, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { DIETS, type Diet, type DietFlag, type Ingredient, type Lang, type Recipe, type Unit } from '../../types';

/** "2 tbsp", "3 Zehen", "1½" (pieces have no unit word). */
export function amountText(amount: number | undefined, unit: Unit | undefined, l: Lang = lang.value): string {
  if (amount == null) return '';
  const n = formatAmount(amount, unit, l);
  if (!unit) return n;
  const u = UNIT_LABELS[unit];
  if (!u) return n;
  const word = amount > 1 ? (l === 'de' ? u.dePl : u.enPl) ?? u[l] : u[l];
  return word ? `${n} ${word}` : n;
}

/** Amount (scaled to the chosen servings), name and note of an ingredient line. */
export function ingredientLine(item: Ingredient, from: number, to: number) {
  return { amount: amountText(scaled(item.amount, from, to), item.unit), name: lt(item.name), note: lt(item.note) };
}

const minutes = (n: number | undefined) => (n == null ? '–' : t('recipe.minutes', { n }));

/** One line per change, e.g. "+ 1 tsp chili flakes", "tofu 400 g → 600 g", "step 4 changed". */
export function changeLines(changes: RecipeChange[]): string[] {
  return changes.map((c) => {
    switch (c.kind) {
      case 'servings':
        return t('change.servings', { from: c.from, to: c.to });
      case 'time':
        return t(c.which === 'prep' ? 'change.prep' : 'change.cook', { from: minutes(c.from), to: minutes(c.to) });
      case 'added':
        return `+ ${[amountText(c.item.amount, c.item.unit), lt(c.item.name)].filter(Boolean).join(' ')}`;
      case 'removed':
        return `− ${[amountText(c.item.amount, c.item.unit), lt(c.item.name)].filter(Boolean).join(' ')}`;
      case 'amount':
        return `${lt(c.item.name)} ${amountText(c.from.amount, c.from.unit) || '–'} → ${amountText(c.to.amount, c.to.unit) || '–'}`;
      case 'step':
        return t(`change.step.${c.change}` as MessageKey, { n: c.n });
    }
  });
}

const SHORT: Record<Diet, string> = { vegan: 'VG', vegetarian: 'V', gluten_free: 'GF', lactose_free: 'LF', halal: 'H' };

/** VG V GF LF H marks for the diets a recipe fits (dashed: with a suitable product). Vegan implies V and LF. */
export function RecipeDietMarks({ diet }: { diet?: Partial<Record<Diet, DietFlag>> }) {
  if (!diet) return null;
  const vegan = diet.vegan === 'yes';
  const marks = DIETS.filter((d) => (diet[d] === 'yes' || diet[d] === 'on_request') && !(vegan && (d === 'vegetarian' || d === 'lactose_free')));
  if (!marks.length) return null;
  return (
    <span class="diet-marks">
      {marks.map((d) => (
        <abbr key={d} class={`diet-mark${diet[d] === 'on_request' ? ' is-request' : ''}`} title={label(DIET_LABELS, d)}>
          {SHORT[d]}
        </abbr>
      ))}
    </span>
  );
}

export const courseLabel = (r: Recipe) => (r.course ? label(RECIPE_COURSE_LABELS, r.course) : '');

/** "35 min", "1 h 20 min". */
export function durationText(total: number | null): string {
  if (total == null) return '';
  if (total < 60) return t('recipe.minutes', { n: total });
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? t('recipe.hoursMinutes', { h, m }) : t('recipe.hours', { h });
}
