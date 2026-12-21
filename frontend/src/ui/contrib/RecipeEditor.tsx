import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError } from '../../data/api';
import { allFoods, foodById, loadCatalog } from '../../data/foods';
import { isAdmin, me, requireSignIn } from '../../data/session';
import { dataReady, recipeInfoById } from '../../data/store';
import { checkTitles } from '../../data/wiki';
import { newClientId, write } from '../../data/write';
import { DIET_LABELS, RECIPE_COURSE_LABELS, RECIPE_TAGS, UNIT_LABELS } from '../../domain/labels';
import { bestFood, foodName, gramsOf, ltBoth } from '../../domain/nutrition';
import {
  draftFromImport,
  draftFromRecipe,
  draftToPayload,
  emptyGroup,
  emptyItem,
  emptyRecipeDraft,
  gramsNow,
  newKey,
  shownDiet,
  type GroupDraft,
  type ItemDraft,
  type RecipeDraft,
} from '../../domain/recipeDraft';
import { parseAmount, parseRecipeAnswer, type RecipeImport } from '../../domain/recipeImport';
import { dietFromFoods, textIn, type RecipeInfo } from '../../domain/recipes';
import { errorText } from '../../errors';
import { label, lang, lt, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { DIETS, RECIPE_COURSES, UNITS, type Diet, type DietFlag, type Ingredient, type RecipeCourse, type Unit, type WriteResult } from '../../types';
import { Chip } from '../common';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { hrefRecipe, replaceRoute } from '../router';
import { FoodPicker } from './FoodPicker';
import { ShareButton } from '../copy';
import { AnswerBox, CopyButton } from './MenuImport';
import { CuisinePicker, PageTop } from './PlaceEditor';
import { recipeFixPrompt, recipePrompt } from './recipePrompt';

export type RecipeEditorMode = 'new' | 'edit' | 'vary';

/** #/recipe/new, #/recipe/<id>/edit (author or admin) and #/recipe/<id>/vary ("my version"). */
export function RecipeEditorPage({ mode, id }: { mode: RecipeEditorMode; id?: string }) {
  const m = me.value;
  const fallback = id ? hrefRecipe(id) : '#/recipes';
  const title = t(`recipeEditor.title.${mode}` as MessageKey);
  useEffect(() => {
    if (!m) requireSignIn(mode === 'new' ? 'signin.reason.addRecipe' : mode === 'vary' ? 'signin.reason.vary' : 'signin.reason.editRecipe');
  }, [!m]);
  useEffect(() => {
    void loadCatalog().catch(() => {});
  }, []);

  const message = (text: string, extra?: ComponentChildren) => (
    <div class="detail page">
      <PageTop title={title} fallback={fallback} />
      <p class="muted">{text}</p>
      {extra}
    </div>
  );
  if (!m) return message(t('editor.signInFirst'));
  if (mode === 'new') return <RecipeForm key="new" mode="new" />;
  const info = id ? recipeInfoById.value.get(id) : undefined;
  if (!info || !info.data) return message(dataReady.value && !info ? t('recipe.gone') : t('common.loading'));
  if (mode === 'edit' && m.id !== info.recipe.createdBy && !isAdmin.value) {
    return message(
      t('recipeEditor.notYours'),
      <a class="btn" href={`#/recipe/${encodeURIComponent(info.recipe.id)}/vary`}>
        {t('recipe.makeVariation')}
      </a>,
    );
  }
  return <RecipeForm key={`${mode}:${info.recipe.id}`} mode={mode} info={info} />;
}

/* ---------- the form, kept on the device until saved ---------- */

interface Stored {
  v: 1;
  draft: RecipeDraft;
  clientId: string;
  baseVersion?: number;
  url?: string;
  answer?: string;
  /** Set after an import (the box asking to check it), null otherwise. */
  notices?: RecipeImport['notices'] | null;
}
const storeKey = (mode: RecipeEditorMode, id?: string) => `moleats.recipeDraft.${mode}${id ? `.${id}` : ''}`;
function loadStored(key: string): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? 'null') as Stored | null;
    return s && s.v === 1 && s.draft && Array.isArray(s.draft.groups) && Array.isArray(s.draft.steps) ? s : null;
  } catch {
    return null;
  }
}
function saveStored(key: string, s: Stored | null) {
  try {
    if (s) localStorage.setItem(key, JSON.stringify(s));
    else localStorage.removeItem(key);
  } catch {
    /* storage full or blocked */
  }
}

function freshState(mode: RecipeEditorMode, info: RecipeInfo | undefined): Stored {
  const draft = info?.data ? draftFromRecipe(info.recipe, info.data, lang.value) : emptyRecipeDraft();
  if (mode === 'vary') draft.sourceUrl = ''; // the variation's source is the original
  return { v: 1, draft, clientId: newClientId(), baseVersion: info?.recipe.version };
}

const unitName = (u: Unit) => UNIT_LABELS[u]?.[lang.value] || t('recipeEditor.unitPiece');
const WIKI_IMAGE = /^https:\/\/upload\.wikimedia\.org\/[^\s"'<>\\]+$/;

/** The picture of the dish's Wikipedia article (null if there is none or Wikipedia doesn't answer in time). */
async function conceptImage(title: string): Promise<string | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000));
  const found = checkTitles([title], 960).then((m) => m.get(title)?.thumb ?? null, () => null);
  const url = await Promise.race([found, timeout]);
  return url && WIKI_IMAGE.test(url) ? url : null;
}

function RecipeForm({ mode, info }: { mode: RecipeEditorMode; info?: RecipeInfo }) {
  const key = storeKey(mode, info?.recipe.id);
  const l = lang.value;
  const restored = useMemo(() => loadStored(key), []);
  const [state] = useState<Stored>(() => restored ?? freshState(mode, info));
  const [d, setD] = useState<RecipeDraft>(state.draft);
  const [baseVersion, setBaseVersion] = useState(state.baseVersion);
  const [url, setUrl] = useState(state.url ?? '');
  const [answer, setAnswer] = useState(state.answer ?? '');
  const [notices, setNotices] = useState<RecipeImport['notices'] | null>(state.notices ?? null);
  const [showRestored, setShowRestored] = useState(!!restored);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [badItem, setBadItem] = useState<string | null>(null);
  const [conflict, setConflict] = useState<number | null>(null);
  const [picking, setPicking] = useState<{ group: string; item: string } | null>(null);
  const dirty = useRef(!!restored);
  const recipeId = info?.recipe.id;
  const fallback = recipeId ? hrefRecipe(recipeId) : '#/recipes';

  useEffect(() => {
    if (dirty.current) saveStored(key, { v: 1, draft: d, clientId: state.clientId, baseVersion, url, answer, notices });
  }, [d, url, answer, notices, baseVersion]);

  const update = (fn: (cur: RecipeDraft) => RecipeDraft) => {
    dirty.current = true;
    setD(fn);
  };
  const set = (patch: Partial<RecipeDraft>) => update((cur) => ({ ...cur, ...patch }));
  const setGroup = (gk: string, fn: (g: GroupDraft) => GroupDraft) => update((cur) => ({ ...cur, groups: cur.groups.map((g) => (g.key === gk ? fn(g) : g)) }));
  const setItem = (gk: string, ik: string, patch: Partial<ItemDraft>) =>
    setGroup(gk, (g) => ({ ...g, items: g.items.map((i) => (i.key === ik ? { ...i, ...patch } : i)) }));

  function startOver() {
    saveStored(key, null);
    const fresh = freshState(mode, info);
    dirty.current = false;
    setD(fresh.draft);
    setBaseVersion(fresh.baseVersion);
    setUrl('');
    setAnswer('');
    setNotices(null);
    setShowRestored(false);
  }

  /* ----- foods: the member's choice, else the best match by name ----- */
  const foods = allFoods.value;
  const matches = useRef(new Map<string, string | null>());
  useEffect(() => matches.current.clear(), [foods]);
  function foodOf(i: ItemDraft): string | undefined {
    if (i.foodPicked) return i.food;
    const name = i.name.text.trim();
    if (!name) return undefined;
    if (!foods.length) return i.food;
    const renamed = !!i.name.orig && textIn(i.name.orig, l).trim() !== name;
    const names = renamed || !i.name.orig ? [name] : [i.generic, name, ...ltBoth(i.name.orig)];
    const k = names.join('|');
    let hit = matches.current.get(k);
    if (hit === undefined) {
      hit = bestFood(names, foods)?.id ?? null;
      matches.current.set(k, hit);
    }
    return hit ?? undefined;
  }
  const named = d.groups.flatMap((g) => g.items).filter((i) => i.name.text.trim());
  const auto = dietFromFoods(
    named.map((i): Ingredient => ({ name: i.name.text, food: foodOf(i) })),
    (id) => foodById.value.get(id)?.diet,
  );
  const diet = shownDiet(d, auto);

  /* ----- saving ----- */
  async function submit(e?: Event, version = baseVersion) {
    e?.preventDefault();
    setError('');
    setBadItem(null);
    setConflict(null);
    const withFoods: RecipeDraft = { ...d, groups: d.groups.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, food: foodOf(i) })) })) };
    const p = draftToPayload(withFoods, l, diet);
    if ('problem' in p) {
      setError(t(`recipeEditor.problem.${p.problem}` as MessageKey));
      if (p.at) setBadItem(p.at);
      return;
    }
    setBusy(true);
    try {
      const concept = d.conceptKey.trim();
      if (!concept) p.recipe.image = null;
      else if (concept !== (info?.recipe.conceptKey ?? '') || !d.image) p.recipe.image = await conceptImage(concept);
      const note = d.note.trim();
      if (mode === 'edit') {
        await write('recipe.update', { id: recipeId, baseVersion: version, clientId: state.clientId, lang: l, recipe: p.recipe, data: p.data, changeNote: note || undefined });
        saveStored(key, null);
        showNotice(t('recipeEditor.saved'));
        replaceRoute(hrefRecipe(recipeId!));
      } else {
        const args: Record<string, unknown> = { clientId: state.clientId, lang: l, recipe: p.recipe, data: p.data };
        if (mode === 'vary') args.variation = { parentId: recipeId, parentVersion: info!.recipe.version, note };
        const res = await write<WriteResult>('recipe.create', args);
        saveStored(key, null);
        showNotice(t(mode === 'vary' ? 'recipeEditor.varied' : 'recipeEditor.added'));
        replaceRoute(hrefRecipe(res.id!));
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'conflict' && typeof err.data?.version === 'number') setConflict(err.data.version);
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const pickItem = picking ? d.groups.find((g) => g.key === picking.group)?.items.find((i) => i.key === picking.item) : undefined;
  const sections = d.groups.length > 1 || d.groups.some((g) => g.title.text.trim());

  return (
    <form class="detail page editor recipe-editor" onSubmit={(e) => void submit(e)} noValidate>
      <PageTop title={t(`recipeEditor.title.${mode}` as MessageKey)} fallback={fallback} />
      {mode === 'vary' && info && <p class="muted">{t('recipeEditor.varyIntro', { title: textIn(info.recipe.title, l) })}</p>}
      {showRestored && (
        <p class="notice" role="status">
          {t('recipeEditor.restored')}{' '}
          <button type="button" class="link-btn" onClick={startOver}>
            {t('recipeEditor.startOver')}
          </button>
        </p>
      )}

      {mode === 'new' && (
        <ImportPanel
          url={url}
          setUrl={(v) => {
            dirty.current = true;
            setUrl(v);
          }}
          answer={answer}
          setAnswer={(v) => {
            dirty.current = true;
            setAnswer(v);
          }}
          hasContent={!!d.title.text.trim() || named.length > 0}
          onImport={(r) => {
            const next = draftFromImport(r, l);
            const src = url.trim();
            if (!next.sourceUrl && /^https?:\/\/\S+$/i.test(src)) next.sourceUrl = src.slice(0, 300);
            update(() => next);
            setNotices(r.notices);
            const n = r.data.groups.reduce((s, g) => s + g.items.length, 0);
            showNotice(t('recipeImport.done', { n, steps: r.data.steps.length }));
          }}
        />
      )}
      {notices && <ImportNotices notices={notices} onClose={() => setNotices(null)} />}

      <label class="field">
        <span class="field-label">{t('recipeEditor.name')} *</span>
        <input value={d.title.text} maxLength={120} required onInput={(e) => set({ title: { ...d.title, text: e.currentTarget.value } })} />
      </label>
      <label class="field">
        <span class="field-label">{t('recipeEditor.description')}</span>
        <textarea
          value={d.description.text}
          maxLength={1000}
          rows={2}
          placeholder={t('recipeEditor.descriptionHint')}
          onInput={(e) => set({ description: { ...d.description, text: e.currentTarget.value } })}
        />
      </label>

      <div class="field-row">
        <label class="field small-field">
          <span class="field-label">{t('recipe.servings')} *</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={d.servings}
            onInput={(e) => set({ servings: Math.round(Number(e.currentTarget.value)) || 0 })}
          />
        </label>
        <label class="field small-field">
          <span class="field-label">{t('recipeEditor.prepMin')}</span>
          <input inputMode="numeric" value={d.prepMin} maxLength={5} onInput={(e) => set({ prepMin: e.currentTarget.value })} />
        </label>
        <label class="field small-field">
          <span class="field-label">{t('recipeEditor.cookMin')}</span>
          <input inputMode="numeric" value={d.cookMin} maxLength={5} onInput={(e) => set({ cookMin: e.currentTarget.value })} />
        </label>
      </div>

      <fieldset class="field">
        <legend class="field-label">{t('recipe.ingredients')} *</legend>
        {d.groups.map((g) => (
          <div class="ing-group" key={g.key}>
            {sections && (
              <div class="ing-group-head">
                <input
                  value={g.title.text}
                  maxLength={80}
                  placeholder={t('recipeEditor.sectionPh')}
                  aria-label={t('recipeEditor.section')}
                  onInput={(e) => setGroup(g.key, (x) => ({ ...x, title: { ...x.title, text: e.currentTarget.value } }))}
                />
                {d.groups.length > 1 && (
                  <button
                    type="button"
                    class="icon-btn"
                    aria-label={t('recipeEditor.removeSection')}
                    onClick={() => update((cur) => ({ ...cur, groups: cur.groups.filter((x) => x.key !== g.key) }))}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                )}
              </div>
            )}
            <ul class="ing-rows">
              {g.items.map((i) => (
                <IngredientRow
                  key={i.key}
                  item={i}
                  food={foodOf(i)}
                  bad={badItem === i.key}
                  onChange={(patch) => setItem(g.key, i.key, patch)}
                  onRemove={() => setGroup(g.key, (x) => ({ ...x, items: x.items.filter((y) => y.key !== i.key) }))}
                  onPickFood={() => setPicking({ group: g.key, item: i.key })}
                />
              ))}
            </ul>
            <button type="button" class="btn btn-sm" onClick={() => setGroup(g.key, (x) => ({ ...x, items: [...x.items, emptyItem()] }))}>
              <Icon name="plus" size={16} /> {t('recipeEditor.addIngredient')}
            </button>
          </div>
        ))}
        <button
          type="button"
          class="link-btn"
          onClick={() => update((cur) => ({ ...cur, groups: [...cur.groups, { ...emptyGroup(), items: [emptyItem(), emptyItem()] }] }))}
        >
          {t('recipeEditor.addSection')}
        </button>
        <p class="muted small">{t('recipeEditor.foodHint')}</p>
      </fieldset>

      <fieldset class="field">
        <legend class="field-label">{t('recipe.steps')} *</legend>
        <ol class="step-rows">
          {d.steps.map((s, n) => (
            <li key={s.key}>
              <textarea
                rows={2}
                value={s.text}
                maxLength={2000}
                aria-label={t('recipeEditor.stepN', { n: n + 1 })}
                placeholder={n === 0 ? t('recipeEditor.stepPh') : ''}
                onInput={(e) => {
                  const text = e.currentTarget.value;
                  update((cur) => ({ ...cur, steps: cur.steps.map((x) => (x.key === s.key ? { ...x, text } : x)) }));
                }}
              />
              <div class="step-tools">
                <button type="button" class="icon-btn" disabled={n === 0} aria-label={t('recipeEditor.stepUp')} onClick={() => update((cur) => ({ ...cur, steps: swap(cur.steps, n, n - 1) }))}>
                  ↑
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  disabled={n === d.steps.length - 1}
                  aria-label={t('recipeEditor.stepDown')}
                  onClick={() => update((cur) => ({ ...cur, steps: swap(cur.steps, n, n + 1) }))}
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  disabled={d.steps.length === 1}
                  aria-label={t('recipeEditor.stepRemove')}
                  onClick={() => update((cur) => ({ ...cur, steps: cur.steps.filter((x) => x.key !== s.key) }))}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            </li>
          ))}
        </ol>
        {d.steps.length < 50 && (
          <button type="button" class="btn btn-sm" onClick={() => update((cur) => ({ ...cur, steps: [...cur.steps, { key: newKey(), text: '' }] }))}>
            <Icon name="plus" size={16} /> {t('recipeEditor.addStep')}
          </button>
        )}
      </fieldset>

      <label class="field">
        <span class="field-label">{t('recipe.course')}</span>
        <select value={d.course} onChange={(e) => set({ course: e.currentTarget.value as RecipeCourse | '' })}>
          <option value="">—</option>
          {RECIPE_COURSES.map((c) => (
            <option key={c} value={c}>
              {label(RECIPE_COURSE_LABELS, c)}
            </option>
          ))}
        </select>
      </label>
      <fieldset class="field">
        <legend class="field-label">
          {t('field.cuisines')} <span class="muted small">{t('editor.upTo', { n: 3 })}</span>
        </legend>
        <CuisinePicker value={d.cuisines} max={3} onChange={(cuisines) => set({ cuisines })} />
      </fieldset>
      <fieldset class="field">
        <legend class="field-label">{t('field.tags')}</legend>
        <div class="chips">
          {Object.keys(RECIPE_TAGS).map((k) => {
            const on = d.tags.includes(k);
            return (
              <Chip key={k} active={on} onClick={() => set({ tags: on ? d.tags.filter((x) => x !== k) : [...d.tags, k] })}>
                {label(RECIPE_TAGS, k)}
              </Chip>
            );
          })}
        </div>
      </fieldset>

      <DietFlags diet={diet} auto={auto} own={d.diet} onChange={(k, v) => set({ diet: { ...d.diet, [k]: v } })} onAuto={(k) => {
        const next = { ...d.diet };
        delete next[k];
        set({ diet: next });
      }} />

      <label class="field">
        <span class="field-label">{t('recipeEditor.concept')}</span>
        <input value={d.conceptKey} maxLength={120} placeholder="Mapo tofu" onInput={(e) => set({ conceptKey: e.currentTarget.value })} />
        <small class="muted">{t('recipeEditor.conceptHint')}</small>
      </label>
      {mode !== 'vary' && (
        <label class="field">
          <span class="field-label">{t('recipeEditor.source')}</span>
          <input type="url" inputMode="url" value={d.sourceUrl} maxLength={300} placeholder="https://" onInput={(e) => set({ sourceUrl: e.currentTarget.value })} />
        </label>
      )}
      {mode !== 'new' && (
        <label class="field">
          <span class="field-label">{t(mode === 'vary' ? 'recipeEditor.varyNote' : 'recipeEditor.changeNote')}</span>
          <input value={d.note} maxLength={300} placeholder={t(mode === 'vary' ? 'recipeEditor.varyNoteHint' : 'recipeEditor.changeNoteHint')} onInput={(e) => set({ note: e.currentTarget.value })} />
        </label>
      )}

      {conflict != null && (
        <div class="form-error" role="alert">
          <p>{t('recipeEditor.conflict', { n: conflict })}</p>
          <div class="form-actions start">
            <a class="btn" href={hrefRecipe(recipeId!)} target="_blank" rel="noopener">
              {t('recipeEditor.conflictLook', { n: conflict })}
            </a>
            <button
              type="button"
              class="btn btn-primary"
              disabled={busy}
              onClick={() => {
                setBaseVersion(conflict);
                void submit(undefined, conflict);
              }}
            >
              {t('recipeEditor.conflictSave')}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}

      <div class="form-actions sticky-actions">
        <button
          type="button"
          class="btn"
          onClick={() => {
            if (dirty.current && !confirm(t('recipeEditor.discard'))) return;
            saveStored(key, null);
            replaceRoute(fallback);
          }}
        >
          {t('common.cancel')}
        </button>
        <span class="grow" />
        <button type="submit" class="btn btn-primary" disabled={busy}>
          {busy && <span class="spinner" aria-hidden="true" />} {t(mode === 'edit' ? 'common.save' : mode === 'vary' ? 'recipeEditor.saveVariation' : 'recipeEditor.add')}
        </button>
      </div>

      <FoodPicker
        open={!!pickItem}
        query={pickItem ? pickItem.generic && !pickItem.foodPicked ? pickItem.generic : pickItem.name.text : ''}
        current={pickItem ? foodOf(pickItem) : undefined}
        onPick={(food) => {
          if (picking) setItem(picking.group, picking.item, { food, foodPicked: true });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </form>
  );
}

function swap<T>(list: T[], a: number, b: number): T[] {
  const out = [...list];
  [out[a], out[b]] = [out[b], out[a]];
  return out;
}

/* ---------- one ingredient ---------- */

function IngredientRow(props: {
  item: ItemDraft;
  food: string | undefined;
  bad: boolean;
  onChange: (patch: Partial<ItemDraft>) => void;
  onRemove: () => void;
  onPickFood: () => void;
}) {
  const { item: i, onChange } = props;
  const food = props.food ? foodById.value.get(props.food) : undefined;
  const named = !!i.name.text.trim();
  const amount = parseAmount(i.amount) ?? undefined;
  const unit = i.unit || undefined;
  // a weight is needed where neither the amount and unit nor the food tell it (no amount, a handful, a pack, pieces of an own food …)
  const needGrams = !!food && gramsOf({ name: '', amount, unit }, food) == null;
  const grams = gramsNow(i, amount);
  return (
    <li class={`ing-row${props.bad ? ' is-bad' : ''}`}>
      <div class="ing-main">
        <input
          class="ing-amount"
          inputMode="decimal"
          value={i.amount}
          maxLength={12}
          placeholder={t('recipeEditor.amountPh')}
          aria-label={t('recipeEditor.amount')}
          aria-invalid={props.bad || undefined}
          onInput={(e) => onChange({ amount: e.currentTarget.value })}
        />
        <select class="ing-unit" value={i.unit} aria-label={t('recipeEditor.unit')} onChange={(e) => onChange({ unit: e.currentTarget.value as Unit | '' })}>
          <option value="">–</option>
          {UNITS.filter((u) => u !== 'piece').map((u) => (
            <option key={u} value={u}>
              {unitName(u)}
            </option>
          ))}
        </select>
        <input
          class="ing-name"
          value={i.name.text}
          maxLength={100}
          placeholder={t('recipeEditor.ingredientPh')}
          aria-label={t('recipeEditor.ingredient')}
          onInput={(e) => onChange({ name: { ...i.name, text: e.currentTarget.value } })}
        />
        <button type="button" class="icon-btn" aria-label={t('recipeEditor.removeIngredient')} onClick={props.onRemove}>
          <Icon name="close" size={16} />
        </button>
      </div>
      {named && (
        <div class="ing-extra">
          <input
            class="ing-note"
            value={i.note.text}
            maxLength={150}
            placeholder={t('recipeEditor.notePh')}
            aria-label={t('recipeEditor.note')}
            onInput={(e) => onChange({ note: { ...i.note, text: e.currentTarget.value } })}
          />
          <button type="button" class={`food-chip${food ? '' : ' is-missing'}`} onClick={props.onPickFood} title={t('recipeEditor.foodTitle')}>
            {food ? foodName(food, lang.value) : t('recipeEditor.noFood')}
          </button>
          {needGrams && (
            <label class="ing-grams">
              <span>≈</span>
              <input
                inputMode="decimal"
                value={grams ?? ''}
                maxLength={7}
                aria-label={t('recipeEditor.gramsLabel')}
                onInput={(e) => {
                  const g = Number(e.currentTarget.value.replace(',', '.'));
                  onChange({ grams: g > 0 ? g : undefined, gramsFor: { amount: i.amount, unit: i.unit } });
                }}
              />
              <span>g</span>
            </label>
          )}
        </div>
      )}
    </li>
  );
}

/* ---------- diet flags ---------- */

const FLAGS: DietFlag[] = ['yes', 'on_request', 'no', 'unknown'];
const FLAG_SIGN: Record<DietFlag, string> = { yes: '✓', on_request: '(✓)', no: '✗', unknown: '?' };

function DietFlags(props: {
  diet: Record<Diet, DietFlag>;
  auto: Record<Diet, DietFlag>;
  own: Partial<Record<Diet, DietFlag>>;
  onChange: (k: Diet, v: DietFlag) => void;
  onAuto: (k: Diet) => void;
}) {
  return (
    <fieldset class="field">
      <legend class="field-label">{t('recipeEditor.diet')}</legend>
      <p class="muted small">{t('recipeEditor.dietHint')}</p>
      <ul class="diet-flags">
        {DIETS.map((k) => {
          const own = props.own[k];
          const auto = props.auto[k];
          return (
            <li key={k}>
              <span class="diet-flag-name">{label(DIET_LABELS, k)}</span>
              <span class="segmented" role="group" aria-label={label(DIET_LABELS, k)}>
                {FLAGS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    class={props.diet[k] === f ? 'active' : ''}
                    aria-pressed={props.diet[k] === f}
                    title={t(`recipeEditor.flag.${f}` as MessageKey)}
                    onClick={() => props.onChange(k, f)}
                  >
                    {FLAG_SIGN[f]}
                  </button>
                ))}
              </span>
              {own == null && auto !== 'unknown' && <span class="muted small">{t('recipeEditor.fromIngredients')}</span>}
              {own != null && auto !== 'unknown' && auto !== own && (
                <button type="button" class="link-btn small" onClick={() => props.onAuto(k)}>
                  {t('recipeEditor.ingredientsSay', { flag: t(`recipeEditor.flag.${auto}` as MessageKey) })}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/* ---------- the AI assistant ---------- */

function ImportPanel(props: {
  url: string;
  setUrl: (v: string) => void;
  answer: string;
  setAnswer: (v: string) => void;
  hasContent: boolean;
  onImport: (r: RecipeImport) => void;
}) {
  const { answer, setAnswer } = props;
  const [problem, setProblem] = useState<RecipeImport | null>(null);
  const src = props.url.trim();
  const validUrl = /^https?:\/\/\S+$/i.test(src) ? src : '';
  const prompt = useMemo(() => recipePrompt(validUrl), [validUrl]);
  function read() {
    const r = parseRecipeAnswer(answer);
    if (r.problem) return setProblem(r);
    setProblem(null);
    if (props.hasContent && !confirm(t('recipeImport.replace'))) return;
    setAnswer('');
    props.onImport(r);
  }
  const p = problem?.problem;
  return (
    <details class="ai-panel" open={!props.hasContent}>
      <summary>
        <Icon name="magic" /> <strong>{t('recipeImport.title')}</strong>
      </summary>
      <p class="muted small">{t('recipeImport.intro')}</p>
      <ol class="import-steps">
        <li>
          <strong>{t('recipeImport.step.source')}</strong>
          <input type="url" inputMode="url" value={props.url} maxLength={300} placeholder="https://" aria-label={t('recipeImport.step.source')} onInput={(e) => props.setUrl(e.currentTarget.value)} />
          <p class="muted small">{t('recipeImport.sourceHint')}</p>
        </li>
        <li>
          <strong>{t('menu.step.copy')}</strong>
          <div class="form-actions start">
            <CopyButton text={prompt} label={t('menu.copyPrompt')} primary />
            <ShareButton text={prompt} photos={!validUrl} />
          </div>
        </li>
        <li>
          <strong>{t('recipeImport.step.ask')}</strong>
          <p class="muted small">{t(validUrl ? 'recipeImport.step.askWeb' : 'recipeImport.step.askPhoto')}</p>
        </li>
        <li>
          <strong>{t('menu.step.paste')}</strong>
          <AnswerBox value={answer} onChange={setAnswer} onRead={read} />
          {p && (
            <div class="form-error problem-box" role="alert">
              <p>{t(`recipeImport.problem.${p}` as MessageKey, { type: problem?.otherType ?? '?' })}</p>
              {p === 'no_data' && <CopyButton text={recipeFixPrompt()} label={t('menu.copyFix')} />}
            </div>
          )}
        </li>
      </ol>
    </details>
  );
}

function ImportNotices({ notices, onClose }: { notices: RecipeImport['notices']; onClose: () => void }) {
  const lines = notices
    .map((n) => {
      switch (n.code) {
        case 'units_unknown':
          return tn('recipeImport.notice.units', n.n);
        case 'servings_missing':
          return t('recipeImport.notice.servings');
        case 'no_steps':
          return t('recipeImport.notice.steps');
        case 'too_many':
          return t('recipeImport.notice.tooMany', { n: n.n });
        case 'estimated':
          return t('recipeImport.notice.estimated', { names: n.names.map((x) => lt(x)).join(', ') });
        case 'no_weight':
          return t('recipeImport.notice.noWeight', { names: n.names.map((x) => lt(x)).join(', ') });
        default:
          return '';
      }
    })
    .filter(Boolean);
  return (
    <div class="notice import-notices" role="status">
      <p>
        <strong>{t('recipeImport.check')}</strong>
      </p>
      <ul>
        <li>{t('recipeImport.notice.foods')}</li>
        {lines.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <button type="button" class="link-btn" onClick={onClose}>
        {t('common.close')}
      </button>
    </div>
  );
}
