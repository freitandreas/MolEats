import { useEffect, useMemo, useState } from 'preact/hooks';
import { allFoods, catalogFailed, loadCatalog } from '../../data/foods';
import { me } from '../../data/session';
import { newClientId, write } from '../../data/write';
import { foodName, searchFoods, type Food } from '../../domain/nutrition';
import { errorText } from '../../errors';
import { formatNumber, lang, t } from '../../i18n';
import type { WriteResult } from '../../types';
import { Sheet } from '../common';
import { Icon } from '../icons';

/** One line about a food: "Onion, raw · 40 kcal" (+ "own food"). */
export function foodLine(f: Food): string {
  const kcal = f.per100.kcal;
  return [foodName(f, lang.value), kcal != null ? t('food.kcal100', { n: formatNumber(Math.round(kcal), 0) }) : '', f.custom ? t('food.own') : '']
    .filter(Boolean)
    .join(' · ');
}

/**
 * Choose the food behind an ingredient (for the nutrition table and diet flags): search the catalog and
 * the members' own foods, take none, or add an own food.
 */
export function FoodPicker(props: { open: boolean; query: string; current?: string; onPick: (id: string | undefined) => void; onClose: () => void }) {
  const [q, setQ] = useState(props.query);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (props.open) {
      setQ(props.query);
      setAdding(false);
      void loadCatalog().catch(() => {});
    }
  }, [props.open]);
  const foods = allFoods.value;
  const hits = useMemo(() => (q.trim() ? searchFoods(q, foods, 12) : []), [q, foods]);
  const current = props.current ? foods.find((f) => f.id === props.current) : undefined;

  return (
    <Sheet open={props.open} onClose={props.onClose} title={adding ? t('food.addTitle') : t('food.pickTitle')}>
      {adding ? (
        <FoodForm
          name={q.trim()}
          onSaved={(id) => props.onPick(id)}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <div class="food-picker">
          <input
            type="search"
            value={q}
            placeholder={t('food.search')}
            aria-label={t('food.search')}
            autoFocus
            onInput={(e) => setQ(e.currentTarget.value)}
          />
          {!foods.length && <p class="muted small">{catalogFailed.value ? t('nutrition.loadFailed') : t('common.loading')}</p>}
          <ul class="food-hits">
            {current && !hits.some((h) => h.food.id === current.id) && (
              <li>
                <button type="button" class="food-hit is-current" onClick={() => props.onPick(current.id)}>
                  <Icon name="check" size={16} /> {foodLine(current)}
                </button>
              </li>
            )}
            {hits.map(({ food }) => (
              <li key={food.id}>
                <button type="button" class={`food-hit${food.id === props.current ? ' is-current' : ''}`} onClick={() => props.onPick(food.id)}>
                  {food.id === props.current && <Icon name="check" size={16} />} {foodLine(food)}
                </button>
              </li>
            ))}
            {q.trim() && foods.length > 0 && !hits.length && <li class="muted small">{t('food.noHits')}</li>}
          </ul>
          <div class="form-actions start">
            <button type="button" class="btn" onClick={() => props.onPick(undefined)}>
              {t('food.none')}
            </button>
            {me.value && (
              <button type="button" class="btn" onClick={() => setAdding(true)}>
                <Icon name="plus" /> {t('food.addOwn')}
              </button>
            )}
          </div>
          <p class="muted small">{t('food.pickHint')}</p>
        </div>
      )}
    </Sheet>
  );
}

const FORM_NUTRIENTS = [
  ['kcal', 'kcal', true],
  ['fat', 'g'],
  ['satFat', 'g'],
  ['carbs', 'g'],
  ['sugars', 'g'],
  ['fibre', 'g'],
  ['protein', 'g'],
  ['salt', 'g'],
  ['b12', 'µg'],
  ['iron', 'mg'],
  ['calcium', 'mg'],
  ['vitD', 'µg'],
] as const;

const DIET_LETTERS = [
  ['V', 'food.diet.V'],
  ['E', 'food.diet.E'],
  ['G', 'food.diet.G'],
  ['L', 'food.diet.L'],
  ['H', 'food.diet.H'],
] as const;

/** A member's own food (e.g. a fortified soy drink from the package): values per 100 g. */
function FoodForm({ name: start, onSaved, onCancel }: { name: string; onSaved: (id: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(start);
  const [values, setValues] = useState<Record<string, string>>({});
  const [piece, setPiece] = useState('');
  const [gml, setGml] = useState('');
  const [diet, setDiet] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clientId = useMemo(() => newClientId(), []);
  const num = (s: string) => Number(s.trim().replace(',', '.'));

  function toggle(letter: string) {
    let next = diet.includes(letter) ? diet.replace(letter, '') : diet + letter;
    if (letter === 'V' && !diet.includes('V')) for (const l of 'EL') if (!next.includes(l)) next += l; // vegan is also vegetarian and lactose-free
    setDiet(next);
  }

  async function save(e: Event) {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError(t('food.needName'));
    const nutrients: Record<string, number> = {};
    for (const [k] of FORM_NUTRIENTS) {
      const s = values[k]?.trim();
      if (!s) continue;
      const v = num(s);
      if (!Number.isFinite(v) || v < 0) return setError(t('food.badValue', { what: t(`nutrient.${k}`) }));
      nutrients[k] = v;
    }
    if (nutrients.kcal == null) return setError(t('food.needKcal'));
    const food: Record<string, unknown> = { name: name.trim(), nutrients };
    if (piece.trim()) {
      const p = num(piece);
      if (!(p > 0)) return setError(t('food.badValue', { what: t('food.piece') }));
      food.portions = { piece: p };
    }
    if (gml.trim()) {
      const g = num(gml);
      if (!(g >= 0.1 && g <= 3)) return setError(t('food.badDensity'));
      food.gml = g;
    }
    if (diet) food.diet = diet;
    setBusy(true);
    try {
      const res = await write<WriteResult>('food.create', { clientId, lang: lang.value, food });
      onSaved(res.id!);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form class="food-form" onSubmit={(e) => void save(e)} noValidate>
      <p class="muted small">{t('food.formHint')}</p>
      <label class="field">
        <span class="field-label">{t('food.name')} *</span>
        <input value={name} maxLength={80} required onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <fieldset class="field">
        <legend class="field-label">{t('food.per100')}</legend>
        <div class="food-values">
          {FORM_NUTRIENTS.map(([k, unit, required]) => (
            <label key={k} class="food-value">
              <span>
                {t(`nutrient.${k}`)}
                {required ? ' *' : ''}
              </span>
              <span class="with-unit">
                <input
                  inputMode="decimal"
                  value={values[k] ?? ''}
                  maxLength={8}
                  onInput={(e) => {
                    const v = e.currentTarget.value;
                    setValues((cur) => ({ ...cur, [k]: v }));
                  }}
                />
                <span class="unit">{unit}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div class="field-row">
        <label class="field grow">
          <span class="field-label">{t('food.piece')}</span>
          <span class="with-unit">
            <input inputMode="decimal" value={piece} maxLength={8} onInput={(e) => setPiece(e.currentTarget.value)} />
            <span class="unit">g</span>
          </span>
        </label>
        <label class="field grow">
          <span class="field-label">{t('food.density')}</span>
          <span class="with-unit">
            <input inputMode="decimal" value={gml} maxLength={5} placeholder="1,0" onInput={(e) => setGml(e.currentTarget.value)} />
            <span class="unit">g/ml</span>
          </span>
        </label>
      </div>
      <fieldset class="field">
        <legend class="field-label">{t('food.dietHead')}</legend>
        <div class="chips">
          {DIET_LETTERS.map(([letter, key]) => (
            <button key={letter} type="button" class={`chip chip-btn${diet.includes(letter) ? ' active' : ''}`} aria-pressed={diet.includes(letter)} onClick={() => toggle(letter)}>
              {t(key)}
            </button>
          ))}
        </div>
      </fieldset>
      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}
      <div class="form-actions">
        <span class="grow" />
        <button type="button" class="btn" onClick={onCancel}>
          {t('common.back')}
        </button>
        <button type="submit" class="btn btn-primary" disabled={busy}>
          {busy && <span class="spinner" aria-hidden="true" />} {t('food.save')}
        </button>
      </div>
    </form>
  );
}
