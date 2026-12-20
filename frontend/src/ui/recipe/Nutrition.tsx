import { useEffect, useState } from 'preact/hooks';
import { catalog, catalogFailed, foodById, loadCatalog } from '../../data/foods';
import { NUTRIENT_UNITS, percentOfIntake, recipeNutrition, roundNutrient, type NutrientKey } from '../../domain/nutrition';
import { formatDecimal, formatNumber, lt, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import type { RecipeData } from '../../types';

const MAIN: { key: NutrientKey; sub?: boolean }[] = [
  { key: 'kcal' },
  { key: 'fat' },
  { key: 'satFat', sub: true },
  { key: 'carbs' },
  { key: 'sugars', sub: true },
  { key: 'fibre' },
  { key: 'protein' },
  { key: 'salt' },
  { key: 'b12' },
  { key: 'iron' },
];
const MORE: { head: MessageKey; keys: NutrientKey[] }[] = [
  { head: 'nutrition.vitamins', keys: ['vitA', 'vitD', 'vitE', 'vitK', 'vitC', 'b1', 'b2', 'b3', 'b6', 'folate'] },
  { head: 'nutrition.minerals', keys: ['calcium', 'magnesium', 'zinc', 'potassium', 'phosphorus', 'selenium'] },
  { head: 'nutrition.fats', keys: ['monoFat', 'polyFat', 'ala', 'epa', 'dha', 'la', 'chol'] },
];
/** Below this share of the weight with a value, the number is shown as "at least". */
const FULL = 0.9;

export function NutritionSection({ data }: { data: RecipeData }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!catalog.value) void loadCatalog().catch(() => {});
  }, []);

  if (!catalog.value) {
    return (
      <section class="detail-section nutrition">
        <h2>{t('nutrition.title')}</h2>
        <p class="muted">{catalogFailed.value ? t('nutrition.loadFailed') : t('common.loading')}</p>
      </section>
    );
  }

  const n = recipeNutrition(data, (id) => foodById.value.get(id));
  const left = [...n.unmatched, ...n.noAmount];
  if (!n.counted) {
    return (
      <section class="detail-section nutrition">
        <h2>{t('nutrition.title')}</h2>
        <p class="muted">{t('nutrition.none')}</p>
      </section>
    );
  }

  const row = (key: NutrientKey, sub = false) => {
    const v = n.perPortion[key];
    if (v == null) return null;
    const per100 = n.per100g[key];
    const partial = (n.coverage[key] ?? 0) < FULL;
    const pct = percentOfIntake(key, v);
    const unit = NUTRIENT_UNITS[key];
    const fmt = (x: number | undefined) => (x == null ? '–' : `${partial ? '≥ ' : ''}${formatDecimal(roundNutrient(x))} ${unit}`);
    return (
      <tr key={key} class={sub ? 'is-sub' : undefined}>
        <th scope="row">
          {t(`nutrient.${key}` as MessageKey)}
          {key === 'kcal' && <span class="muted small"> ({formatNumber(Math.round(v * 4.184), 0)} kJ)</span>}
        </th>
        <td>{fmt(v)}</td>
        <td>{fmt(per100)}</td>
        <td class="ri">{pct == null ? '' : `${formatNumber(Math.round(pct), 0)} %`}</td>
      </tr>
    );
  };

  const anyPartial = Object.values(n.coverage).some((c) => (c ?? 0) < FULL);
  return (
    <section class="detail-section nutrition">
      <h2>{t('nutrition.title')}</h2>
      <div class="table-wrap">
        <table class="nutrition-table">
          <thead>
            <tr>
              <th scope="col">
                <span class="visually-hidden">{t('nutrition.nutrient')}</span>
              </th>
              <th scope="col">{t('nutrition.perPortion', { g: formatNumber(Math.round(n.gramsPerPortion), 0) })}</th>
              <th scope="col">{t('nutrition.per100')}</th>
              <th scope="col" class="ri">
                <abbr title={t('nutrition.riLong')}>{t('nutrition.ri')}</abbr>
              </th>
            </tr>
          </thead>
          <tbody>{MAIN.map((m) => row(m.key, m.sub))}</tbody>
          {open &&
            MORE.map((group) => (
              <tbody key={group.head}>
                <tr class="group-head">
                  <th scope="rowgroup" colSpan={4}>
                    {t(group.head)}
                  </th>
                </tr>
                {group.keys.map((k) => row(k))}
              </tbody>
            ))}
        </table>
      </div>
      <button type="button" class="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('nutrition.less') : t('nutrition.more')}
      </button>
      {left.length > 0 && (
        <p class="muted small nutrition-coverage">
          {t('nutrition.missing', { n: n.counted, total: n.total })} {left.map((i) => lt(i.name)).join(', ')}
        </p>
      )}
      <p class="muted small">
        {anyPartial ? `${t('nutrition.partial')} ` : ''}
        {t('nutrition.source')}
      </p>
    </section>
  );
}
