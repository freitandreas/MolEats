import { useEffect, useMemo, useState } from 'preact/hooks';
import { allFoods, loadCatalog } from '../../data/foods';
import { addShop, clearPantry, kitchen, kitchenSettings, pantryId, setInPantry, setKitchenSettings } from '../../data/kitchen';
import { dataReady, recipeInfos } from '../../data/store';
import {
  cookOptions,
  haveFrom,
  ideasPrompt,
  ingredientCandidates,
  isBasic,
  live,
  nameKey,
  onList,
  type CookOption,
  type IdeaOptions,
} from '../../domain/kitchen';
import { DIET_LABELS } from '../../domain/labels';
import { foodName, searchFoods } from '../../domain/nutrition';
import { textIn } from '../../domain/recipes';
import { label, lang, t, tn } from '../../i18n';
import { DIETS, type Diet } from '../../types';
import { Chip } from '../common';
import { CopyButton } from '../copy';
import { FeedbackLink } from '../feedback';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { RecipeCard } from './RecipeList';
import { KitchenNote, RecipeTabs } from './RecipeTabs';

const SHOW = 40;
const IDEAS_KEY = 'moleats.ideaOptions';

function loadIdeas(): IdeaOptions {
  const base: IdeaOptions = { servings: 2, minutes: 0, diets: [], strict: false, count: 3 };
  try {
    const v = JSON.parse(localStorage.getItem(IDEAS_KEY) ?? 'null');
    if (v && typeof v === 'object') {
      if (Number.isInteger(v.servings) && v.servings >= 1 && v.servings <= 20) base.servings = v.servings;
      if ([0, 20, 30, 45, 60].includes(v.minutes)) base.minutes = v.minutes;
      if (Array.isArray(v.diets)) base.diets = v.diets.filter((d: string) => (DIETS as readonly string[]).includes(d));
      if (typeof v.strict === 'boolean') base.strict = v.strict;
      if ([3, 5].includes(v.count)) base.count = v.count;
    }
  } catch {
    /* defaults */
  }
  return base;
}

export function CookPage() {
  const l = lang.value;
  const settings = kitchenSettings.value;
  const pantry = live(kitchen.value.pantry).sort((a, b) => a.name.localeCompare(b.name, l));
  const infos = recipeInfos.value;
  const candidates = useMemo(() => ingredientCandidates(infos, l), [infos, l]);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const selected = new Set(pantry.map((p) => p.id));
  const q = nameKey(query);

  const shown = candidates.filter((c) => !(settings.basics && isBasic(c.name)) && (!q || nameKey(c.name).includes(q)));
  const known = new Set(candidates.map((c) => c.key.replace(/ /g, '-').slice(0, 80)));
  useEffect(() => {
    if (q.length >= 2) void loadCatalog().catch(() => {});
  }, [q.length >= 2]);
  const more =
    q.length >= 2
      ? searchFoods(query, allFoods.value, 8)
          .map((h) => h.food)
          .filter((f) => !known.has(pantryId(f.id, '')))
      : [];
  const exact = q && (candidates.some((c) => nameKey(c.name) === q) || more.some((f) => nameKey(foodName(f, l)) === q) || pantry.some((p) => nameKey(p.name) === q));

  const have = haveFrom(pantry, settings.basics);
  const options = pantry.length ? cookOptions(infos, have, settings.maxMissing) : [];
  const groups = [0, 1, 2, 3].map((n) => options.filter((o) => o.missing.length === n)).filter((g) => g.length);

  const toggle = (c: { id: string; name: string; food?: string }) => setInPantry([c], !selected.has(c.id));

  return (
    <div class="list kitchen-page cook-page">
      <RecipeTabs />
      <div class="list-head">
        <h1 class="list-title">{t('cook.title')}</h1>
      </div>
      <p class="muted">{t('cook.intro')}</p>
      <KitchenNote />

      <section class="detail-section">
        <div class="section-head">
          <h2>{t('cook.have', { n: pantry.length })}</h2>
          {pantry.length > 0 && (
            <button type="button" class="link-btn" onClick={() => confirm(t('cook.clearConfirm')) && clearPantry()}>
              {t('cook.clear')}
            </button>
          )}
        </div>
        {pantry.length ? (
          <div class="chips pantry-chips">
            {pantry.map((p) => (
              <button key={p.id} type="button" class="chip chip-btn active" aria-pressed="true" onClick={() => setInPantry([p], false)} title={t('cook.remove')}>
                {p.name} <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
        ) : (
          <p class="muted">{t('cook.nothingYet')}</p>
        )}
      </section>

      <section class="detail-section">
        <h2>{t('cook.pick')}</h2>
        <label class="field">
          <span class="visually-hidden">{t('cook.find')}</span>
          <input type="search" value={query} placeholder={t('cook.find')} autoComplete="off" onInput={(e) => setQuery(e.currentTarget.value)} />
        </label>
        <div class="chips">
          {(all || q ? shown : shown.slice(0, SHOW)).map((c) => {
            const id = c.key.replace(/ /g, '-').slice(0, 80);
            return (
              <Chip key={id} small active={selected.has(id)} onClick={() => toggle({ id, name: c.name, food: c.food })}>
                {c.name}
              </Chip>
            );
          })}
          {more.map((f) => {
            const id = pantryId(f.id, '');
            return (
              <Chip key={id} small active={selected.has(id)} onClick={() => toggle({ id, name: foodName(f, l), food: f.id })}>
                {foodName(f, l)}
              </Chip>
            );
          })}
          {q && !exact && (
            <button type="button" class="chip chip-btn chip-add" onClick={() => (setInPantry([{ name: query.trim().slice(0, 80) }], true), setQuery(''))}>
              <Icon name="plus" size={14} /> {t('cook.addOwn', { name: query.trim() })}
            </button>
          )}
        </div>
        {!q && !all && shown.length > SHOW && (
          <button type="button" class="link-btn" onClick={() => setAll(true)}>
            {t('cook.showAll', { n: shown.length })}
          </button>
        )}
        {!candidates.length && dataReady.value && <p class="muted">{t('cook.noIngredients')}</p>}
        <div class="cook-settings">
          <label class="check">
            <input type="checkbox" checked={settings.basics} onChange={(e) => setKitchenSettings({ basics: e.currentTarget.checked })} />
            <span>{t('cook.basics')}</span>
          </label>
          <div class="field-inline">
            <span>{t('cook.maxMissing')}</span>
            <div class="segmented segmented-sm" role="group" aria-label={t('cook.maxMissing')}>
              {[0, 1, 2, 3].map((n) => (
                <button key={n} type="button" class={settings.maxMissing === n ? 'active' : ''} aria-pressed={settings.maxMissing === n} onClick={() => setKitchenSettings({ maxMissing: n })}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section class="detail-section">
        <h2>{t('cook.results')}</h2>
        {!pantry.length ? (
          <p class="muted">{t('cook.pickFirst')}</p>
        ) : !groups.length ? (
          <p class="muted">{t('cook.none')}</p>
        ) : (
          groups.map((g) => (
            <div key={g[0].missing.length} class="cook-group">
              <h3 class="sub-head">{g[0].missing.length ? tn('cook.missingN', g[0].missing.length) : t('cook.ready')}</h3>
              <ul class="cards">
                {g.map((o) => (
                  <li key={o.info.recipe.id}>
                    <RecipeCard info={o.info} />
                    {o.missing.length > 0 && <Missing option={o} />}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      <Ideas names={pantry.map((p) => p.name)} basics={settings.basics} />
      <FeedbackLink area="cook" />
    </div>
  );
}

function Missing({ option }: { option: CookOption }) {
  const l = lang.value;
  const shop = live(kitchen.value.shop);
  const items = option.missing.map((i) => ({ name: textIn(i.name, l), amount: i.amount, unit: i.unit, food: i.food, recipes: [option.info.recipe.id] }));
  const todo = items.filter((i) => !onList(shop, i));
  return (
    <div class="cook-missing">
      <span>
        {t('cook.missing')} {items.map((i) => i.name).join(', ')}
      </span>
      {todo.length ? (
        <button
          type="button"
          class="btn btn-sm"
          onClick={() => {
            addShop(todo);
            showNotice(tn('shop.added', todo.length));
          }}
        >
          <Icon name="cart" size={16} /> {t('cook.toList')}
        </button>
      ) : (
        <span class="muted small">
          <Icon name="check" size={14} /> {t('cook.onList')}
        </span>
      )}
    </div>
  );
}

function Ideas({ names, basics }: { names: string[]; basics: boolean }) {
  const [o, setO] = useState<IdeaOptions>(loadIdeas);
  const set = (change: Partial<IdeaOptions>) => {
    const next = { ...o, ...change };
    setO(next);
    try {
      localStorage.setItem(IDEAS_KEY, JSON.stringify(next));
    } catch {
      /* memory only */
    }
  };
  const toggleDiet = (d: Diet) => set({ diets: o.diets.includes(d) ? o.diets.filter((x) => x !== d) : [...o.diets, d] });
  return (
    <section class="detail-section ideas">
      <h2>
        <Icon name="magic" size={20} /> {t('ideas.title')}
      </h2>
      <p class="muted">{t('ideas.intro')}</p>
      <div class="ideas-options">
        <div class="field-inline">
          <span>{t('recipe.servings')}</span>
          <div class="stepper" role="group" aria-label={t('recipe.servings')}>
            <button type="button" class="icon-btn" disabled={o.servings <= 1} onClick={() => set({ servings: o.servings - 1 })} aria-label={t('recipe.fewer')}>
              −
            </button>
            <span aria-live="polite">{o.servings}</span>
            <button type="button" class="icon-btn" disabled={o.servings >= 20} onClick={() => set({ servings: o.servings + 1 })} aria-label={t('recipe.more')}>
              +
            </button>
          </div>
        </div>
        <label class="select field-inline">
          <span>{t('ideas.time')}</span>
          <select value={String(o.minutes)} onChange={(e) => set({ minutes: Number(e.currentTarget.value) })}>
            <option value="0">{t('ideas.anyTime')}</option>
            {[20, 30, 45, 60].map((m) => (
              <option key={m} value={String(m)}>
                {t('ideas.upTo', { n: m })}
              </option>
            ))}
          </select>
        </label>
        <label class="select field-inline">
          <span>{t('ideas.count')}</span>
          <select value={String(o.count)} onChange={(e) => set({ count: Number(e.currentTarget.value) })}>
            {[3, 5].map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div class="chips">
        {DIETS.map((d) => (
          <Chip key={d} small active={o.diets.includes(d)} onClick={() => toggleDiet(d)}>
            {label(DIET_LABELS, d)}
          </Chip>
        ))}
      </div>
      <label class="check">
        <input type="checkbox" checked={o.strict} onChange={(e) => set({ strict: e.currentTarget.checked })} />
        <span>{t('ideas.strict')}</span>
      </label>
      {names.length ? (
        <CopyButton text={ideasPrompt(names, basics, o, lang.value)} label={t('ideas.copy')} primary />
      ) : (
        <p class="muted">{t('ideas.pickFirst')}</p>
      )}
      <p class="muted small">{t('ideas.after')}</p>
    </section>
  );
}
