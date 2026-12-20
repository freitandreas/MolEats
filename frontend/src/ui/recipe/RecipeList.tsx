import { effect, signal } from '@preact/signals';
import { requireSignIn, savedSet } from '../../data/session';
import { dataReady, photosByTarget, recipeInfos, search, userById } from '../../data/store';
import { CUISINES, DIET_LABELS, RECIPE_COURSE_LABELS } from '../../domain/labels';
import { coverPhoto, photoUrl } from '../../domain/photos';
import { QUICK_MINUTES, emptyRecipeFilters, matchesRecipeFilters, recipeMatches, sortRecipes, type RecipeFilters, type RecipeInfo } from '../../domain/recipes';
import { formatNumber, label, lt, t, tn } from '../../i18n';
import { DIETS, RECIPE_COURSES } from '../../types';
import { Chip, scoreClass } from '../common';
import { Icon } from '../icons';
import { go, hrefRecipe } from '../router';
import { RecipeDietMarks, courseLabel, durationText } from './parts';
import { RecipeTabs } from './RecipeTabs';

const KEY = 'moleats.recipeFilters';
function initial(): RecipeFilters {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && Array.isArray(v.diets)) return { ...emptyRecipeFilters(), ...v };
  } catch {
    /* ignore */
  }
  return emptyRecipeFilters();
}
export const recipeFilters = signal<RecipeFilters>(initial());
effect(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(recipeFilters.value));
  } catch {
    /* ignore */
  }
});

export function RecipeList() {
  const f = recipeFilters.value;
  const q = search.value.trim();
  const saved = savedSet.value;
  const list = sortRecipes(recipeInfos.value.filter((i) => matchesRecipeFilters(i, f, saved) && (!q || recipeMatches(i, q))));
  const set = (patch: Partial<RecipeFilters>) => (recipeFilters.value = { ...f, ...patch });
  const active = f.diets.length + (f.course ? 1 : 0) + (f.quick ? 1 : 0) + (f.saved ? 1 : 0);

  return (
    <div class="list recipe-list-page">
      <RecipeTabs />
      <div class="list-head">
        <h1 class="list-title">{t('recipes.title')}</h1>
        <span class="count" aria-live="polite">
          {tn('recipes.count', list.length)}
        </span>
        <button type="button" class="btn btn-sm add-btn" onClick={() => requireSignIn('signin.reason.addRecipe') && go('#/recipe/new')}>
          <Icon name="plus" size={18} />
          <span>{t('recipes.add')}</span>
        </button>
      </div>
      <div class="recipe-filters" role="group" aria-label={t('filters.title')}>
        <div class="chips">
          {DIETS.map((d) => (
            <Chip key={d} small active={f.diets.includes(d)} onClick={() => set({ diets: f.diets.includes(d) ? f.diets.filter((x) => x !== d) : [...f.diets, d] })}>
              {label(DIET_LABELS, d)}
            </Chip>
          ))}
          <Chip small active={f.quick} onClick={() => set({ quick: !f.quick })}>
            {t('recipes.quick', { n: QUICK_MINUTES })}
          </Chip>
          <Chip small active={f.saved} onClick={() => set({ saved: !f.saved })}>
            {t('recipes.saved')}
          </Chip>
        </div>
        <label class="select">
          <span class="visually-hidden">{t('recipe.course')}</span>
          <select value={f.course} onChange={(e) => set({ course: e.currentTarget.value })}>
            <option value="">{t('recipes.allCourses')}</option>
            {RECIPE_COURSES.map((c) => (
              <option key={c} value={c}>
                {label(RECIPE_COURSE_LABELS, c)}
              </option>
            ))}
          </select>
        </label>
        {active > 0 && (
          <button type="button" class="link-btn" onClick={() => (recipeFilters.value = emptyRecipeFilters())}>
            {t('filters.reset')}
          </button>
        )}
      </div>
      {!dataReady.value ? (
        <p class="empty">{t('common.loading')}</p>
      ) : list.length === 0 ? (
        <div class="empty">
          <p>{recipeInfos.value.length ? t('recipes.noMatch') : t('recipes.none')}</p>
        </div>
      ) : (
        <ul class="cards">
          {list.map((info) => (
            <li key={info.recipe.id}>
              <RecipeCard info={info} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function RecipeCard({ info }: { info: RecipeInfo }) {
  const r = info.recipe;
  const cover = coverPhoto(photosByTarget.value.get(`recipe:${r.id}`) ?? []);
  const thumb = cover ? photoUrl(cover, 256) : r.image && /^https:\/\/upload\.wikimedia\.org\//.test(r.image) ? r.image : null;
  const author = r.createdBy ? userById.value.get(r.createdBy)?.name : undefined;
  const saved = savedSet.value.has(`recipe:${r.id}`);
  const sub = [courseLabel(r), (r.cuisines ?? []).map((c) => label(CUISINES, c)).join(' / ')].filter(Boolean).join(' · ');
  return (
    <a class={`card recipe-card${thumb ? ' has-thumb' : ''}`} href={hrefRecipe(r.id)}>
      {thumb && <img class="card-thumb" src={thumb} alt="" width={72} height={72} loading="lazy" decoding="async" referrerpolicy="no-referrer" />}
      <div class="card-top">
        <h3 class="card-title">{lt(r.title)}</h3>
        <span class={`badge ${scoreClass(info.rating.overall)}`}>{info.rating.overall === null ? '★ –' : `★ ${formatNumber(info.rating.overall)}`}</span>
      </div>
      {sub && <div class="card-sub">{sub}</div>}
      <div class="card-meta">
        {info.minutes != null && (
          <span>
            <Icon name="clock" size={14} /> {durationText(info.minutes)}
          </span>
        )}
        {author && <span>{t('recipe.by', { name: author })}</span>}
        {r.parentId && <span class="muted">{t('recipe.variationMark')}</span>}
        {saved ? (
          <span class="saved-mark" title={t('save.saved')}>
            <Icon name="bookmark" size={14} />
          </span>
        ) : null}
        <RecipeDietMarks diet={r.diet} />
      </div>
    </a>
  );
}
