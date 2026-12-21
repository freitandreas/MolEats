import { useEffect, useMemo, useState } from 'preact/hooks';
import { catalog, catalogFailed, foodById, loadCatalog } from '../../data/foods';
import { recipeInfoById } from '../../data/store';
import { dayDate } from '../../domain/kitchen';
import { intakeFlags, NUTRIENT_UNITS, percentOfIntake, recipeNutrition, REFERENCE_INTAKE, roundNutrient, weekNutrition, type NutrientKey } from '../../domain/nutrition';
import { formatDay, formatDecimal, formatNumber, locale, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';

const ROWS: { key: NutrientKey; sub?: boolean }[] = [
  { key: 'kcal' },
  { key: 'protein' },
  { key: 'fat' },
  { key: 'satFat', sub: true },
  { key: 'carbs' },
  { key: 'sugars', sub: true },
  { key: 'fibre' },
  { key: 'salt' },
];

const value = (key: NutrientKey, v: number) => `${formatDecimal(roundNutrient(v))} ${NUTRIENT_UNITS[key]}`;
const nutrient = (key: NutrientKey) => t(`nutrient.${key}` as MessageKey);
const weekday = (date: string) => new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(dayDate(date));

/**
 * What one person gets from the planned recipes: energy per day as bars (with the reference intake),
 * the daily average of the main nutrients, and the vitamins and minerals far from the reference.
 * Only planned recipe meals count, which the note says.
 */
export function WeekNutrition({ entries, days }: { entries: { date: string; recipeId?: string }[]; days: string[] }) {
  useEffect(() => {
    if (!catalog.value) void loadCatalog().catch(() => {});
  }, []);
  const foods = foodById.value;
  const infos = recipeInfoById.value;
  const w = useMemo(
    () =>
      catalog.value
        ? weekNutrition(entries, days, (id) => {
            const data = infos.get(id)?.data;
            return data ? recipeNutrition(data, (f) => foods.get(f)) : null;
          })
        : null,
    [entries, days, foods, infos, catalog.value],
  );
  const firstWithData = w?.days.find((d) => d.counted > 0)?.date ?? days[0];
  const [picked, setPicked] = useState<string | null>(null);
  const shown = w?.days.find((d) => d.date === (picked ?? firstWithData));

  if (!entries.some((e) => e.recipeId)) return null;
  if (!w) {
    return (
      <section class="detail-section week-nutrition">
        <h2>{t('weekNutrition.title')}</h2>
        <p class="muted">{catalogFailed.value ? t('nutrition.loadFailed') : t('common.loading')}</p>
      </section>
    );
  }
  if (!w.counted) {
    return (
      <section class="detail-section week-nutrition">
        <h2>{t('weekNutrition.title')}</h2>
        <p class="muted">{t('weekNutrition.none')}</p>
      </section>
    );
  }

  const ri = REFERENCE_INTAKE.kcal!;
  const top = Math.max(ri * 1.3, ...w.days.map((d) => d.perPerson.kcal ?? 0));
  // Lows only mean something when the plan covers a good part of each day.
  const flags = intakeFlags(w.avg);
  if ((w.avg.kcal ?? 0) < ri * 0.5) flags.low = [];
  return (
    <section class="detail-section week-nutrition">
      <h2>{t('weekNutrition.title')}</h2>
      <p class="muted small">{t('weekNutrition.intro')}</p>

      <figure class="kcal-days">
        <figcaption class="visually-hidden">{t('weekNutrition.chart')}</figcaption>
        <div class="kcal-plot" role="group" aria-label={t('weekNutrition.chart')}>
          <div class="kcal-ref" style={{ bottom: `${(ri / top) * 100}%` }}>
            <span>{t('weekNutrition.reference', { n: formatNumber(ri, 0) })}</span>
          </div>
          {w.days.map((d) => {
            const kcal = d.perPerson.kcal;
            const active = d.date === shown?.date;
            return (
              <button
                type="button"
                key={d.date}
                class={`kcal-day${active ? ' is-active' : ''}${kcal == null ? ' is-empty' : ''}`}
                aria-pressed={active}
                aria-label={`${formatDay(dayDate(d.date), true)}: ${kcal == null ? t('weekNutrition.noData') : value('kcal', kcal)}`}
                onClick={() => setPicked(d.date)}
                onPointerEnter={() => setPicked(d.date)}
              >
                <span class="kcal-bar" style={{ height: kcal == null ? '0' : `${(kcal / top) * 100}%` }} />
              </button>
            );
          })}
        </div>
        <div class="kcal-labels" aria-hidden="true">
          {w.days.map((d) => (
            <span key={d.date} class={d.date === shown?.date ? 'is-active' : ''}>
              {weekday(d.date)}
            </span>
          ))}
        </div>
      </figure>
      {shown && (
        <p class="kcal-detail" aria-live="polite">
          <strong>{formatDay(dayDate(shown.date))}</strong>{' '}
          {shown.counted
            ? ['kcal', 'protein', 'fat', 'carbs']
                .map((k) => {
                  const v = shown.perPerson[k as NutrientKey];
                  return v == null ? null : k === 'kcal' ? value('kcal', v) : `${nutrient(k as NutrientKey)} ${value(k as NutrientKey, v)}`;
                })
                .filter(Boolean)
                .join(' · ')
            : t('weekNutrition.noData')}
          {shown.meals > shown.counted && shown.counted > 0 && <span class="muted"> · {t('weekNutrition.dayPartial', { n: shown.counted, total: shown.meals })}</span>}
        </p>
      )}

      <div class="table-wrap">
        <table class="nutrition-table">
          <thead>
            <tr>
              <th scope="col">
                <span class="visually-hidden">{t('nutrition.nutrient')}</span>
              </th>
              <th scope="col">{t('weekNutrition.perDay')}</th>
              <th scope="col" class="ri">
                <abbr title={t('nutrition.riLong')}>{t('nutrition.ri')}</abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(({ key, sub }) => {
              const v = w.avg[key];
              if (v == null) return null;
              const pct = percentOfIntake(key, v);
              return (
                <tr key={key} class={sub ? 'is-sub' : undefined}>
                  <th scope="row">{nutrient(key)}</th>
                  <td>{value(key, v)}</td>
                  <td class="ri">
                    {pct == null ? (
                      ''
                    ) : (
                      <span class="ri-meter">
                        <span class="ri-track" aria-hidden="true">
                          <span style={{ width: `${Math.min(100, pct)}%` }} />
                        </span>
                        {formatNumber(Math.round(pct), 0)} %
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(flags.low.length > 0 || flags.high.length > 0) && (
        <ul class="intake-flags">
          {flags.high.length > 0 && (
            <li>
              <strong>{t('weekNutrition.high')}</strong> {flags.high.map((f) => `${nutrient(f.key)} (${formatNumber(Math.round(f.pct), 0)} %)`).join(', ')}
            </li>
          )}
          {flags.low.length > 0 && (
            <li>
              <strong>{t('weekNutrition.low')}</strong>{' '}
              {flags.low
                .slice(0, 6)
                .map((f) => `${nutrient(f.key)} (${formatNumber(Math.round(f.pct), 0)} %)`)
                .join(', ')}
            </li>
          )}
        </ul>
      )}
      <p class="muted small">
        {t('weekNutrition.counted', { n: w.counted, total: w.meals, days: w.countedDays })}
        {w.uncounted > 0 ? ` ${t('weekNutrition.uncounted', { n: w.uncounted })}` : ''}
        {w.partial > 0 ? ` ${t('weekNutrition.partial', { n: w.partial })}` : ''} {t('weekNutrition.onlyPlanned')}
      </p>
    </section>
  );
}
