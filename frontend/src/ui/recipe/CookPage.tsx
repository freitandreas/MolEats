import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { allFoods, foodById, loadCatalog } from '../../data/foods';
import { addShop, clearPantry, kitchen, kitchenSettings, pantryId, setInPantry, setKitchenSettings } from '../../data/kitchen';
import { dataReady, recipeInfos } from '../../data/store';
import { AISLES, aisleOfGroup, type Aisle } from '../../domain/aisles';
import {
  closestOptions,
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
import { bestFood, foodName, searchFoods } from '../../domain/nutrition';
import { textIn } from '../../domain/recipes';
import { label, lang, t, tn } from '../../i18n';
import { DIETS, type Diet } from '../../types';
import { Chip } from '../common';
import { CopyButton, ShareButton } from '../copy';
import { FeedbackLink } from '../feedback';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { RecipeCard } from './RecipeList';
import { KitchenNote, RecipeTabs } from './RecipeTabs';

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

/** Picker entry: an ingredient of the recipes, or something the member added themselves. */
interface Entry {
  id: string;
  name: string;
  food?: string;
  aisle: Aisle;
}

const PER_AISLE = 12;

export function CookPage() {
  const l = lang.value;
  const settings = kitchenSettings.value;
  const pantry = live(kitchen.value.pantry).sort((a, b) => a.name.localeCompare(b.name, l));
  const infos = recipeInfos.value;
  const foods = foodById.value;
  useEffect(() => {
    void loadCatalog().catch(() => {}); // aisles, and similar items in either language
  }, []);

  const candidates = useMemo(() => ingredientCandidates(infos, l), [infos, l]);
  const aisleOf = (food?: string) => aisleOfGroup(food ? foods.get(food)?.group : undefined);
  const entries = useMemo(() => {
    const out: Entry[] = candidates
      .filter((c) => !(settings.basics && isBasic(c.name)))
      .map((c) => ({ id: candidateId(c.key), name: c.name, ...(c.food ? { food: c.food } : {}), aisle: aisleOf(c.food) }));
    const known = new Set(out.map((e) => e.id));
    for (const p of pantry) if (!known.has(p.id)) out.push({ id: p.id, name: p.name, ...(p.food ? { food: p.food } : {}), aisle: aisleOf(p.food) });
    return out;
  }, [candidates, kitchen.value.pantry, settings.basics, foods]);

  const have = useMemo(
    () =>
      haveFrom(
        pantry,
        settings.basics,
        (id) => foods.get(id)?.group,
        (id) => {
          const f = foods.get(id);
          return f ? [f.name.en, f.name.de] : [];
        },
      ),
    [kitchen.value.pantry, settings.basics, foods],
  );
  const options = useMemo(() => (pantry.length ? cookOptions(infos, have, settings.maxMissing) : []), [infos, have, settings.maxMissing]);
  const closest = useMemo(() => (pantry.length && !options.length ? closestOptions(infos, have) : []), [infos, have, options]);
  const groups = [0, 1, 2, 3].map((n) => options.filter((o) => o.missing.length === n)).filter((g) => g.length);

  const results = useRef<HTMLElement>(null);
  const [resultsInView, setResultsInView] = useState(true);
  useEffect(() => {
    const el = results.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // hidden while the results are on screen or already scrolled past
    const io = new IntersectionObserver(([e]) => setResultsInView(e.isIntersecting || e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const found = options.length || closest.length;

  return (
    <div class="list kitchen-page cook-page">
      <RecipeTabs />
      <div class="list-head">
        <h1 class="list-title">{t('cook.title')}</h1>
      </div>
      <p class="muted cook-intro">{t('cook.intro')}</p>
      <KitchenNote />

      <Picker entries={entries} pantryIds={new Set(pantry.map((p) => p.id))} count={pantry.length} />

      <section class="detail-section cook-results" ref={results} aria-live="polite">
        <div class="section-head">
          <h2>{t('cook.results')}</h2>
          <div class="field-inline">
            <span class="muted small">{t('cook.maxMissing')}</span>
            <div class="segmented segmented-sm" role="group" aria-label={t('cook.maxMissing')}>
              {[0, 1, 2, 3].map((n) => (
                <button key={n} type="button" class={settings.maxMissing === n ? 'active' : ''} aria-pressed={settings.maxMissing === n} onClick={() => setKitchenSettings({ maxMissing: n })}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
        {!pantry.length ? (
          <p class="muted">{t('cook.pickFirst')}</p>
        ) : groups.length ? (
          groups.map((g) => (
            <div key={g[0].missing.length} class="cook-group">
              <h3 class="sub-head">{g[0].missing.length ? tn('cook.missingN', g[0].missing.length) : t('cook.ready')}</h3>
              <ResultList options={g} />
            </div>
          ))
        ) : closest.length ? (
          <div class="cook-group">
            <h3 class="sub-head">{t('cook.closest')}</h3>
            <p class="muted small">{t('cook.closestHint', { n: settings.maxMissing })}</p>
            <ResultList options={closest} />
          </div>
        ) : (
          <p class="muted">{t('cook.noMatch')}</p>
        )}
      </section>

      <Ideas names={pantry.map((p) => p.name)} basics={settings.basics} />
      <FeedbackLink area="cook" />

      {found > 0 && !resultsInView && (
        <button type="button" class="cook-jump" onClick={() => results.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          {tn('cook.jump', found)} <Icon name="chevron-down" size={16} />
        </button>
      )}
    </div>
  );
}

/** Pantry id of a recipe ingredient (its grouping key). */
const candidateId = (key: string) => key.replace(/ /g, '-').slice(0, 80);

function Picker({ entries, pantryIds, count }: { entries: Entry[]; pantryIds: Set<string>; count: number }) {
  const l = lang.value;
  const settings = kitchenSettings.value;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<Aisle>>(new Set());
  const q = nameKey(query);
  useEffect(() => {
    if (q.length >= 2) void loadCatalog().catch(() => {});
  }, [q.length >= 2]);

  const toggle = (e: { id: string; name: string; food?: string }) => setInPantry([e], !pantryIds.has(e.id));
  const chip = (e: { id: string; name: string; food?: string }) => (
    <Chip key={e.id} small active={pantryIds.has(e.id)} onClick={() => toggle(e)}>
      {e.name}
    </Chip>
  );

  let body;
  if (q) {
    const hits = entries.filter((e) => nameKey(e.name).includes(q));
    const shown = new Set(hits.map((e) => e.id));
    const more =
      q.length >= 2
        ? searchFoods(query, allFoods.value, 8)
            .map((h) => h.food)
            .filter((f) => !shown.has(pantryId(f.id, '')))
        : [];
    const exact = hits.some((e) => nameKey(e.name) === q) || more.some((f) => nameKey(foodName(f, l)) === q);
    const addOwn = () => {
      const name = query.trim().slice(0, 80);
      const food = bestFood([name], allFoods.value); // a known food also matches recipes that name it differently
      setInPantry([food ? { id: pantryId(food.id, ''), name, food: food.id } : { name }], true);
      setQuery('');
    };
    body = (
      <div class="chips">
        {hits.map(chip)}
        {more.map((f) => chip({ id: pantryId(f.id, ''), name: foodName(f, l), food: f.id }))}
        {!exact && (
          <button type="button" class="chip chip-btn chip-add" onClick={addOwn}>
            <Icon name="plus" size={14} /> {t('cook.addOwn', { name: query.trim() })}
          </button>
        )}
      </div>
    );
  } else if (!entries.length) {
    body = dataReady.value ? <p class="muted">{t('cook.noIngredients')}</p> : null;
  } else {
    body = AISLES.map((a) => {
      const list = entries.filter((e) => e.aisle === a);
      if (!list.length) return null;
      const all = open.has(a);
      const visible = all ? list : list.filter((e, i) => i < PER_AISLE || pantryIds.has(e.id));
      const n = list.filter((e) => pantryIds.has(e.id)).length;
      return (
        <div key={a} class="aisle">
          <h3 class="aisle-head">
            {t(`aisle.${a}`)}
            {n > 0 && <span class="aisle-count">{n}</span>}
          </h3>
          <div class="chips">
            {visible.map(chip)}
            {list.length > visible.length && (
              <button type="button" class="chip chip-btn chip-more" onClick={() => setOpen(new Set([...open, a]))}>
                {t('cook.more', { n: list.length - visible.length })}
              </button>
            )}
          </div>
        </div>
      );
    });
  }

  return (
    <section class="cook-picker" aria-label={t('cook.pick')}>
      <div class="cook-picker-head">
        <strong>{count ? tn('cook.haveN', count) : t('cook.tapHint')}</strong>
        {count > 0 && (
          <button type="button" class="link-btn" onClick={() => confirm(t('cook.clearConfirm')) && clearPantry()}>
            {t('cook.clear')}
          </button>
        )}
      </div>
      <label class="field">
        <span class="visually-hidden">{t('cook.find')}</span>
        <input type="search" value={query} placeholder={t('cook.find')} autoComplete="off" onInput={(e) => setQuery(e.currentTarget.value)} />
      </label>
      <div class="cook-aisles">{body}</div>
      <label class="check cook-basics">
        <input type="checkbox" checked={settings.basics} onChange={(e) => setKitchenSettings({ basics: e.currentTarget.checked })} />
        <span>{t('cook.basics')}</span>
      </label>
    </section>
  );
}

function ResultList({ options }: { options: CookOption[] }) {
  return (
    <ul class="cards">
      {options.map((o) => (
        <li key={o.info.recipe.id} class="cook-result">
          <RecipeCard info={o.info} />
          {(o.missing.length > 0 || o.swaps.length > 0 || o.optional.length > 0) && <ResultFoot option={o} />}
        </li>
      ))}
    </ul>
  );
}

function ResultFoot({ option }: { option: CookOption }) {
  const l = lang.value;
  const shop = live(kitchen.value.shop);
  const items = option.missing.map((i) => ({ name: textIn(i.name, l), amount: i.amount, unit: i.unit, food: i.food, recipes: [option.info.recipe.id] }));
  const todo = items.filter((i) => !onList(shop, i));
  return (
    <div class="cook-foot">
      {items.length > 0 && (
        <div class="cook-foot-row">
          <span>
            <strong>{t('cook.missing')}</strong> {items.map((i) => i.name).join(', ')}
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
      )}
      {option.swaps.length > 0 && (
        <div class="cook-foot-row muted">
          <span>
            <strong>{t('cook.instead')}</strong> {option.swaps.map((s) => t('cook.swap', { have: s.using, want: textIn(s.item.name, l) })).join(' · ')}
          </span>
        </div>
      )}
      {option.optional.length > 0 && (
        <div class="cook-foot-row muted">
          <span>
            <strong>{t('cook.optional')}</strong> {option.optional.map((i) => textIn(i.name, l)).join(', ')}
          </span>
        </div>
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
    <section class="cook-ideas ideas">
      <h2>
        <Icon name="magic" size={20} /> <span>{t('ideas.title')}</span>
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
        <div class="form-actions start">
          <CopyButton text={ideasPrompt(names, basics, o, lang.value)} label={t('ideas.copy')} primary />
          <ShareButton text={ideasPrompt(names, basics, o, lang.value)} />
        </div>
      ) : (
        <p class="muted">{t('ideas.pickFirst')}</p>
      )}
      <p class="muted small">{t('ideas.after')}</p>
    </section>
  );
}
