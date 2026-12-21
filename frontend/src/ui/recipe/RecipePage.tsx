import { useEffect, useState } from 'preact/hooks';
import { me, requireSignIn } from '../../data/session';
import { dataReady, photosByTarget, ratingsByTarget, recipeInfoById, userById } from '../../data/store';
import { checkTitles, wikiUrl, type WikiPage } from '../../data/wiki';
import { optimistic, write } from '../../data/write';
import { CUISINES, DIET_LABELS, RECIPE_TAGS } from '../../domain/labels';
import { coverPhoto, photoUrl } from '../../domain/photos';
import { diffRecipes } from '../../domain/recipeDiff';
import type { RecipeInfo } from '../../domain/recipes';
import { errorText } from '../../errors';
import { formatDate, formatNumber, label, lt, t, tn } from '../../i18n';
import { DIETS, type Comment, type Photo, type RecipeData, type RecipeVersion } from '../../types';
import { Stars, safeUrl } from '../common';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { Action, ActionBar } from '../place/ActionBar';
import { CommentsSection, type SpecialComment } from '../place/Comments';
import { PhotoGrid } from '../place/Photos';
import { RATING_DETAILS, RatingsSection } from '../place/Ratings';
import { uploading } from '../place/state';
import { back, go, hrefCooking, hrefRecipe } from '../router';
import { PlanSheet, ShopSheet, recipeDrafts } from './KitchenSheets';
import { NutritionSection } from './Nutrition';
import { RecipeCard } from './RecipeList';
import { changeLines, courseLabel, durationText, ingredientLine } from './parts';

export function RecipePage({ id, version }: { id: string; version?: number }) {
  const info = recipeInfoById.value.get(id);
  if (!info) {
    return (
      <article class="detail recipe-page">
        <TopBar />
        <p class="muted">{dataReady.value ? t('recipe.gone') : t('common.loading')}</p>
      </article>
    );
  }
  return <RecipeView key={`${id}:${version ?? ''}`} info={info} version={version} />;
}

function TopBar() {
  return (
    <div class="detail-top">
      <button type="button" class="icon-btn" onClick={() => back('#/recipes')} aria-label={t('recipe.back')}>
        <Icon name="back" />
      </button>
    </div>
  );
}

function RecipeView({ info, version }: { info: RecipeInfo; version?: number }) {
  const r = info.recipe;
  const m = me.value;
  const old = version && version !== r.version ? info.versions.find((v) => v.version === version) : undefined;
  const data: RecipeData | null = old?.data ?? info.data;
  const [servings, setServings] = useState(data?.servings ?? 2);
  const photos = photosByTarget.value.get(`recipe:${r.id}`) ?? [];
  const cover = coverPhoto(photos);
  const coverSource = safeUrl(cover?.source);
  const hero = cover ? photoUrl(cover, 960) : r.image && /^https:\/\/upload\.wikimedia\.org\//.test(r.image) ? r.image : null;
  const ratings = (ratingsByTarget.value.get(`recipe:${r.id}`) ?? []).filter((x) => !x.deleted);
  const myRating = m ? (ratings.find((x) => x.userId === m.id)?.overall ?? null) : null;
  const canEdit = !!m && (m.id === r.createdBy || m.role === 'admin');
  const author = r.createdBy ? userById.value.get(r.createdBy)?.name : undefined;
  const parent = r.parentId ? recipeInfoById.value.get(r.parentId) : undefined;
  const source = safeUrl(r.sourceUrl);
  const sub = [courseLabel(r), ...(r.cuisines ?? []).map((c) => label(CUISINES, c))].filter(Boolean).join(' · ');

  async function remove() {
    if (!confirm(t('recipe.deleteConfirm'))) return;
    const undo = optimistic('Recipes', [{ id: r.id, deleted: true }]);
    go('#/recipes');
    try {
      await write('recipe.delete', { id: r.id });
      showNotice(t('recipe.deleted'));
    } catch (e) {
      undo();
      showNotice(errorText(e), 'error');
    }
  }

  return (
    <article class="detail recipe-page">
      <TopBar />
      {hero && (
        <figure class="detail-hero">
          <img src={hero} alt="" decoding="async" referrerpolicy="no-referrer" />
          {coverSource && (
            <figcaption>
              <a href={coverSource} target="_blank" rel="noopener noreferrer">
                {t('photos.source', { host: new URL(coverSource).hostname.replace(/^www\./, '') })}
              </a>
            </figcaption>
          )}
        </figure>
      )}
      <header class="detail-head">
        <h1>{lt(r.title)}</h1>
        {sub && <p class="detail-sub">{sub}</p>}
        {r.parentId && (
          <p class="based-on">
            {parent ? (
              <>
                {t('recipe.basedOn')} <a href={hrefRecipe(parent.recipe.id)}>{lt(parent.recipe.title)}</a>
                {parent.recipe.createdBy ? ` ${t('recipe.byName', { name: userById.value.get(parent.recipe.createdBy)?.name ?? t('common.formerMember') })}` : ''}
              </>
            ) : (
              t('recipe.basedOnGone')
            )}
          </p>
        )}
        <div class="detail-facts">
          <span class="fact">
            {info.rating.overall === null ? (
              <span class="muted">{t('rating.none')}</span>
            ) : (
              <>
                <Stars value={info.rating.overall} size="sm" /> {formatNumber(info.rating.overall)} <span class="muted">({info.rating.count})</span>
              </>
            )}
          </span>
          {info.minutes != null && (
            <span class="fact">
              <Icon name="clock" size={16} /> {durationText(info.minutes)}
              {data?.prepMin != null && data.cookMin != null && (
                <span class="muted small"> ({t('recipe.prepCook', { prep: data.prepMin, cook: data.cookMin })})</span>
              )}
            </span>
          )}
        </div>
        <DietLine info={info} />
        {r.tags?.length ? (
          <div class="card-tags">
            {r.tags.map((tag) => (
              <span class="chip chip-sm" key={tag}>
                {label(RECIPE_TAGS, tag)}
              </span>
            ))}
          </div>
        ) : null}
        {lt(r.description) && <p class="note">{lt(r.description)}</p>}
      </header>

      <ActionBar placeId={r.id} targetType="recipe" myRating={myRating} editHref={canEdit ? `#/recipe/${encodeURIComponent(r.id)}/edit` : null}>
        <Action icon="copy" text={t('recipe.makeVariation')} onClick={() => requireSignIn('signin.reason.vary') && go(`#/recipe/${encodeURIComponent(r.id)}/vary`)} />
      </ActionBar>

      {old && <OldVersionBanner info={info} shown={old} />}

      {data ? (
        <>
          <Ingredients data={data} servings={servings} setServings={setServings} />
          {!old && <KitchenActions recipeId={r.id} servings={servings} />}
          <section class="detail-section">
            <div class="section-head">
              <h2>{t('recipe.steps')}</h2>
              {data.steps.length > 0 && (
                <a class="btn btn-primary btn-sm" href={hrefCooking(r.id, servings !== data.servings ? servings : undefined)}>
                  <Icon name="play" size={16} /> {t('cooking.open')}
                </a>
              )}
            </div>
            <ol class="steps">
              {data.steps.map((s, i) => (
                <li key={i}>{lt(s)}</li>
              ))}
            </ol>
          </section>
          <NutritionSection data={data} />
        </>
      ) : (
        <p class="muted">{t('common.loading')}</p>
      )}

      <RecipePhotos recipeId={r.id} photos={photos} />

      {info.variations.length > 0 && (
        <section class="detail-section">
          <h2>{t('recipe.variations', { n: info.variations.length })}</h2>
          <ul class="cards">
            {info.variations.map((v) => {
              const vi = recipeInfoById.value.get(v.id);
              return vi ? (
                <li key={v.id}>
                  <RecipeCard info={vi} />
                </li>
              ) : null;
            })}
          </ul>
        </section>
      )}

      <section class="detail-section">
        <h2>{t('place.ratings')}</h2>
        <RatingsSection rating={info.rating} ratings={ratings} details={RATING_DETAILS.recipe} />
      </section>

      <section class="detail-section" id="comments">
        <h2>{t('place.comments')}</h2>
        <CommentsSection targetType="recipe" targetId={r.id} special={variationComment(info)} />
      </section>

      <footer class="detail-foot muted">
        <span>{t('recipe.addedBy', { date: formatDate(r.createdAt), name: author ?? t('common.formerMember') })}</span>
        {source && (
          <span>
            {t('recipe.source')}{' '}
            <a href={source} target="_blank" rel="noopener noreferrer">
              {new URL(source).hostname.replace(/^www\./, '')}
            </a>
          </span>
        )}
        <Versions info={info} shown={old?.version ?? r.version} />
        {canEdit && (
          <button type="button" class="link-btn danger" onClick={() => void remove()}>
            {t('recipe.delete')}
          </button>
        )}
      </footer>
    </article>
  );
}

function DietLine({ info }: { info: RecipeInfo }) {
  const diet = info.recipe.diet ?? {};
  const fits = DIETS.filter((d) => diet[d] === 'yes' || diet[d] === 'on_request');
  if (!fits.length) return null;
  return (
    <ul class="recipe-diets">
      {fits.map((d) => (
        <li key={d} class={diet[d] === 'on_request' ? 'is-request' : ''}>
          <Icon name="check" size={14} /> {label(DIET_LABELS, d)}
          {diet[d] === 'on_request' && <span class="muted small"> ({t(d === 'halal' ? 'recipe.withHalalMeat' : 'recipe.withSuitable')})</span>}
        </li>
      ))}
    </ul>
  );
}

/** Plan the recipe on a day, or put its ingredients on the shopping list (both stay on the member's devices). */
function KitchenActions({ recipeId, servings }: { recipeId: string; servings: number }) {
  const [open, setOpen] = useState<'' | 'plan' | 'shop'>('');
  return (
    <div class="kitchen-actions">
      <button type="button" class="btn btn-sm" onClick={() => setOpen('plan')}>
        <Icon name="calendar" size={16} /> {t('recipe.plan')}
      </button>
      <button type="button" class="btn btn-sm" onClick={() => setOpen('shop')}>
        <Icon name="cart" size={16} /> {t('recipe.toShopping')}
      </button>
      {open === 'plan' && <PlanSheet recipeId={recipeId} servings={servings} onClose={() => setOpen('')} />}
      {open === 'shop' && <ShopSheet title={tn('shop.forServings', servings)} drafts={recipeDrafts(recipeId, servings)} onClose={() => setOpen('')} />}
    </div>
  );
}

function Ingredients({ data, servings, setServings }: { data: RecipeData; servings: number; setServings: (n: number) => void }) {
  const [pages, setPages] = useState<Map<string, WikiPage | null>>(new Map());
  const titles = data.groups.flatMap((g) => g.items.map((i) => i.wiki ?? '')).filter(Boolean);
  useEffect(() => {
    let live = true;
    if (titles.length) void checkTitles(titles, 96).then((m) => live && setPages(m));
    return () => {
      live = false;
    };
  }, [titles.join('|')]);

  return (
    <section class="detail-section">
      <div class="section-head">
        <h2>{t('recipe.ingredients')}</h2>
        <div class="stepper" role="group" aria-label={t('recipe.servings')}>
          <button type="button" class="icon-btn" disabled={servings <= 1} onClick={() => setServings(servings - 1)} aria-label={t('recipe.fewer')}>
            −
          </button>
          <span aria-live="polite">{tn('recipe.servingsN', servings)}</span>
          <button type="button" class="icon-btn" disabled={servings >= 100} onClick={() => setServings(servings + 1)} aria-label={t('recipe.more')}>
            +
          </button>
        </div>
      </div>
      {data.groups.map((g, gi) => (
        <div key={gi} class="ingredient-group">
          {lt(g.title) && <h3 class="sub-head">{lt(g.title)}</h3>}
          <ul class="recipe-ingredients">
            {g.items.map((item, i) => {
              const line = ingredientLine(item, data.servings, servings);
              const page = item.wiki ? pages.get(item.wiki) : undefined;
              const name = item.wiki && page !== null ? (
                <a href={wikiUrl(page?.title ?? item.wiki)} target="_blank" rel="noopener noreferrer">
                  {line.name}
                </a>
              ) : (
                line.name
              );
              return (
                <li key={i}>
                  {page?.thumb ? (
                    <img src={page.thumb} alt="" width={32} height={32} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                  ) : (
                    <span class="ingredient-ph" aria-hidden="true" />
                  )}
                  <span class="amount">{line.amount}</span>
                  <span class="what">
                    {name}
                    {line.note && <span class="muted">, {line.note}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function RecipePhotos({ recipeId, photos }: { recipeId: string; photos: Photo[] }) {
  const uploadKey = `recipe:${recipeId}`;
  const busy = uploading.value?.targetKey === uploadKey;
  return (
    <section class="detail-section">
      <h2>{t('place.photos')}</h2>
      {photos.length || busy ? null : <p class="muted">{t('recipe.noPhotos')}</p>}
      <PhotoGrid photos={photos} uploadKey={uploadKey} />
    </section>
  );
}

function OldVersionBanner({ info, shown }: { info: RecipeInfo; shown: RecipeVersion }) {
  const before = info.versions.find((v) => v.version === shown.version - 1);
  const lines = before ? changeLines(diffRecipes(before.data, shown.data)) : [];
  return (
    <div class="notice version-banner" role="status">
      <p>
        <strong>{t('recipe.oldVersion', { n: shown.version, total: info.recipe.version ?? info.versions.length })}</strong>{' '}
        <a href={hrefRecipe(info.recipe.id)}>{t('recipe.showCurrent')}</a>
      </p>
      {lines.length > 0 && <p class="change-lines">{t('recipe.changesFrom', { n: shown.version - 1 })} {lines.join(' · ')}</p>}
    </div>
  );
}

function Versions({ info, shown }: { info: RecipeInfo; shown?: number }) {
  if (info.versions.length < 2) return null;
  return (
    <details class="versions">
      <summary>{t('recipe.versions', { n: info.versions.length })}</summary>
      <ol reversed>
        {[...info.versions].reverse().map((v, i, list) => {
          const prev = list[i + 1];
          const lines = prev ? changeLines(diffRecipes(prev.data, v.data)) : [];
          const who = v.createdBy ? userById.value.get(v.createdBy)?.name : undefined;
          const current = v.version === info.recipe.version;
          return (
            <li key={v.id} class={v.version === shown ? 'is-shown' : ''}>
              <a href={hrefRecipe(info.recipe.id, current ? undefined : v.version)}>{t('recipe.version', { n: v.version })}</a> · {formatDate(v.createdAt)}
              {who ? ` · ${who}` : ''}
              {current ? ` · ${t('recipe.current')}` : ''}
              {lt(v.changeNote) && <span> – “{lt(v.changeNote)}”</span>}
              {lines.length > 0 && <div class="change-lines small">{lines.join(' · ')}</div>}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

/** "Anna made a variation: Spicy mapo tofu – “less oil” · + 1 tsp chili flakes · …" */
function variationComment(info: RecipeInfo): SpecialComment {
  return (c: Comment) => {
    if (c.kind !== 'variation') return null;
    const vid = typeof c.data?.recipeId === 'string' ? c.data.recipeId : '';
    const variation = vid ? recipeInfoById.value.get(vid) : undefined;
    const from = info.versions.find((v) => v.version === Number(c.data?.version));
    const first = variation?.versions.find((v) => v.version === 1) ?? variation?.versions[0];
    const lines = from && first ? changeLines(diffRecipes(from.data, first.data)) : [];
    return (
      <div class="variation-note">
        <p>
          {t('recipe.madeVariation')}{' '}
          {variation ? <a href={hrefRecipe(variation.recipe.id)}>{lt(variation.recipe.title)}</a> : <em>{t('recipe.gone')}</em>}
          {c.text ? <> – “{c.text}”</> : null}
        </p>
        {lines.length > 0 && <p class="change-lines">{lines.join(' · ')}</p>}
      </div>
    );
  };
}


