import { useEffect, useRef, useState } from 'preact/hooks';
import { me, requireSignIn } from '../../data/session';
import { dataReady, dishScoreByRef, dishes, photosByTarget, placeInfoById, ratingsByTarget, userById } from '../../data/store';
import { checkTitles, wikiSummary, wikiUrl, type WikiPage, type WikiSummary } from '../../data/wiki';
import { send } from '../../data/outbox';
import { newClientId } from '../../data/write';
import { dietFlag, dishPriceChange, dishRef, formatPrice, pickName } from '../../domain/dishes';
import { DIET_LABELS } from '../../domain/labels';
import { coverPhoto, photoUrl } from '../../domain/photos';
import { errorText } from '../../errors';
import { formatNumber, label, lang, lt, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { DIETS, type Dish, type Photo, type Rating } from '../../types';
import { ChangeBadge } from '../change';
import { Sheet, safeUrl } from '../common';
import { contrib } from '../contrib/lazy';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { CommentsSection } from '../place/Comments';
import { wasText } from '../place/Menu';
import { PhotoGrid } from '../place/Photos';
import { uploading } from '../place/state';
import { back, hrefDish, hrefPlace } from '../router';
import { StarInput } from '../StarInput';

const sameConcept = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const newestFirst = (a: Photo, b: Photo) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '');

/** A dish of the current menu, over the place page (route #/place/<id>/dish/<key>). */
export function DishSheet({ placeId, dishKey }: { placeId: string; dishKey: string }) {
  const info = placeInfoById.value.get(placeId);
  const dish = info?.dishes.find((d) => (d.key ?? d.id) === dishKey);
  const close = () => back(hrefPlace(placeId));
  if (!dish || !info) {
    return (
      <Sheet open onClose={close} title={t('dish.title')}>
        <p class="muted">{!dataReady.value ? t('common.loading') : t('dish.gone')}</p>
      </Sheet>
    );
  }
  return <DishView key={dishRef(dish)} dish={dish} currency={info.menu?.currency} placeName={info.place.name} onClose={close} />;
}

function DishView({ dish, currency, placeName, onClose }: { dish: Dish; currency?: string; placeName: string; onClose: () => void }) {
  const ref = dishRef(dish);
  const l = lang.value;
  const name = lt(dish.name) || dish.nameOrig || '';
  const orig = dish.nameOrig && dish.nameOrig.toLowerCase() !== name.toLowerCase() ? dish.nameOrig : '';
  const desc = lt(dish.description);
  const own = (photosByTarget.value.get(`dish:${ref}`) ?? []).slice().sort(newestFirst);
  const elsewhere = dish.conceptKey ? dishes.value.filter((d) => d.placeId !== dish.placeId && sameConcept(d.conceptKey, dish.conceptKey)) : [];
  const [wiki, setWiki] = useState<WikiSummary | null>(null);

  useEffect(() => {
    let live = true;
    setWiki(null);
    if (dish.conceptKey) void wikiSummary(dish.conceptKey, l).then((s) => live && setWiki(s));
    return () => {
      live = false;
    };
  }, [dish.conceptKey, l]);

  // Picture: a member's photo of this dish, else one from the restaurant's website, else one of the
  // same kind of dish elsewhere, else Wikipedia's.
  let hero: { src: string; caption: string; href?: string } | null = null;
  const cover = coverPhoto(own);
  const source = safeUrl(cover?.source);
  if (cover && source) {
    hero = { src: photoUrl(cover, 900) ?? '', caption: t('photos.source', { host: new URL(source).hostname.replace(/^www\./, '') }), href: source };
  } else if (cover) {
    hero = { src: photoUrl(cover, 900) ?? '', caption: t('dish.photoBy', { name: userById.value.get(cover.createdBy ?? '')?.name ?? t('common.formerMember') }) };
  } else {
    for (const other of elsewhere) {
      const ph = (photosByTarget.value.get(`dish:${dishRef(other)}`) ?? []).slice().sort(newestFirst)[0];
      if (ph) {
        const at = placeInfoById.value.get(other.placeId)?.place.name ?? '';
        hero = { src: photoUrl(ph, 900) ?? '', caption: t('dish.similarAt', { place: at }), href: hrefDish(other.placeId, other.key ?? other.id) };
        break;
      }
    }
    if (!hero && wiki?.image) hero = { src: wiki.image, caption: t('dish.wikiPicture'), href: wiki.url };
  }

  return (
    <Sheet open onClose={onClose} title={name}>
      <div class="dish-sheet">
        <figure class={`dish-hero${hero ? '' : ' is-empty'}`}>
          {hero ? (
            <>
              <img src={hero.src} alt="" referrerpolicy="no-referrer" decoding="async" />
              <figcaption>
                {hero.href ? (
                  <a href={hero.href} {...(hero.href.startsWith('#') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>
                    {hero.caption}
                  </a>
                ) : (
                  hero.caption
                )}
              </figcaption>
            </>
          ) : (
            <Icon name="dish" size={48} />
          )}
        </figure>

        <div class="dish-head">
          {orig && <p class="dish-orig">{orig}</p>}
          <p class="dish-where muted small">
            {[placeName, pickName(dish.section, l) || t(`menu.course.${dish.course ?? 'main'}` as MessageKey)].join(' · ')}
          </p>
          {dish.price != null && (
            <p class="dish-price-lg">
              {formatPrice(dish.price, currency, l)}
              {dishPriceChange(dish) !== null && (
                <>
                  {' '}
                  <ChangeBadge change={dishPriceChange(dish)!} /> <span class="dish-was muted">{wasText(dish, currency)}</span>
                </>
              )}
            </p>
          )}
          {desc && <p>{desc}</p>}
        </div>

        <DishRating dish={dish} />

        <section class="detail-section">
          <h3 class="sub-head">{t('dish.diets')}</h3>
          <ul class="dish-diets">
            {DIETS.map((k) => {
              const f = dietFlag(dish, k);
              return (
                <li key={k} class={`f-${f}`}>
                  <span>{label(DIET_LABELS, k)}</span> <span class="dish-diet-flag">{t(`menu.flag.${f}` as MessageKey)}</span>
                </li>
              );
            })}
          </ul>
          <p class="muted small">{t('dish.dietNote')}</p>
        </section>

        <DishPhotos refKey={ref} photos={own} />

        {dish.ingredients?.length ? <Ingredients dish={dish} /> : null}

        {wiki && (
          <section class="detail-section wiki-about">
            <h3 class="sub-head">{wiki.title}</h3>
            <p>{wiki.extract}</p>
            <p class="muted small">
              <a href={wiki.url} target="_blank" rel="noopener noreferrer">
                {t('dish.wikiMore')}
              </a>{' '}
              · {t('dish.wikiLicence')}
            </p>
          </section>
        )}

        {elsewhere.length > 0 && <AlsoServed others={elsewhere} />}

        <section class="detail-section">
          <h3 class="sub-head">{t('place.comments')}</h3>
          <CommentsSection targetType="dish" targetId={ref} focusable={false} />
        </section>
      </div>
    </Sheet>
  );
}

function DishRating({ dish }: { dish: Dish }) {
  const ref = dishRef(dish);
  const m = me.value;
  const mine = m ? (ratingsByTarget.value.get(`dish:${ref}`) ?? []).find((r) => r.userId === m.id) : undefined;
  const score = dishScoreByRef.value.get(ref);

  async function rate(v: number | null) {
    if (!requireSignIn('signin.reason.rateDish') || !m) return;
    const now = new Date().toISOString();
    if (v === null) {
      if (!mine) return;
      try {
        const r = await send('rating.delete', { targetType: 'dish', targetId: ref }, {
          kind: 'rating',
          label: t('outbox.label.ratingRemoved', { name: lt(dish.name) }),
          show: [{ table: 'Ratings', rows: [{ id: mine.id, deleted: true }] }],
        });
        if (r.queued) showNotice(t('outbox.queued'));
      } catch (e) {
        showNotice(errorText(e), 'error');
      }
      return;
    }
    const clientId = newClientId();
    const row: Rating = {
      ...(mine ?? { id: `r${clientId.slice(0, 16)}`, createdAt: now, createdBy: m.id }), // the server keeps 16 characters
      targetType: 'dish',
      targetId: ref,
      userId: m.id,
      overall: v,
      updatedAt: now,
    };
    try {
      const r = await send('rating.set', { targetType: 'dish', targetId: ref, overall: v, clientId }, {
        kind: 'rating',
        label: t('outbox.label.rating', { name: lt(dish.name) }),
        show: [{ table: 'Ratings', rows: [row] }],
      });
      if (r.queued) showNotice(t('outbox.queued'));
    } catch (e) {
      showNotice(errorText(e), 'error');
    }
  }

  return (
    <section class="detail-section dish-rating">
      <div class="rating-row rating-main">
        <span>{mine ? t('dish.yourRating') : t('dish.rate')}</span>
        <StarInput optional value={mine?.overall ?? null} onChange={(v) => void rate(v)} label={t('dish.rate')} />
      </div>
      <p class="muted small">
        {score ? `★ ${formatNumber(score.avg)} · ${tn('rating.count', score.count)}` : t('dish.noRatings')}
      </p>
    </section>
  );
}

function DishPhotos({ refKey, photos }: { refKey: string; photos: Photo[] }) {
  const input = useRef<HTMLInputElement>(null);
  const uploadKey = `dish:${refKey}`;
  const busy = uploading.value?.targetKey === uploadKey;
  return (
    <section class="detail-section">
      <h3 class="sub-head">{t('place.photos')}</h3>
      <PhotoGrid photos={photos} uploadKey={uploadKey} size="sm" />
      <button
        type="button"
        class="btn btn-sm"
        disabled={busy}
        onClick={() => {
          if (!requireSignIn('signin.reason.photo')) return;
          void contrib.get().catch(() => {});
          input.current?.click();
        }}
      >
        <Icon name="camera" size={18} /> {t('dish.addPhoto')}
      </button>
      <input
        ref={input}
        class="visually-hidden"
        type="file"
        accept="image/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length) void contrib.get().then((c) => c.uploadPhotos(files, { targetType: 'dish', targetId: refKey }));
        }}
      />
    </section>
  );
}

function Ingredients({ dish }: { dish: Dish }) {
  const list = dish.ingredients ?? [];
  const [pages, setPages] = useState<Map<string, WikiPage | null>>(new Map());
  const titles = list.map((x) => x.wiki ?? '').filter(Boolean);
  useEffect(() => {
    let live = true;
    if (titles.length) void checkTitles(titles, 96).then((m) => live && setPages(m));
    return () => {
      live = false;
    };
  }, [titles.join('|')]);
  return (
    <section class="detail-section">
      <h3 class="sub-head">{t('dish.ingredients')}</h3>
      <ul class="ingredients">
        {list.map((x, i) => {
          const page = x.wiki ? pages.get(x.wiki) : undefined;
          const text = pickName(x, lang.value);
          const body = (
            <>
              {page?.thumb ? (
                <img src={page.thumb} alt="" width={40} height={40} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
              ) : (
                <span class="ingredient-ph" aria-hidden="true" />
              )}
              <span>{text}</span>
            </>
          );
          return (
            <li key={i}>
              {x.wiki && page !== null ? (
                <a class="ingredient" href={wikiUrl(page?.title ?? x.wiki)} target="_blank" rel="noopener noreferrer">
                  {body}
                </a>
              ) : (
                <span class="ingredient">{body}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function AlsoServed({ others }: { others: Dish[] }) {
  const scores = dishScoreByRef.value;
  const rows = others
    .map((d) => ({ d, place: placeInfoById.value.get(d.placeId), score: scores.get(dishRef(d)) }))
    .filter((x) => x.place)
    .sort((a, b) => (b.score?.avg ?? 0) - (a.score?.avg ?? 0))
    .slice(0, 8);
  if (!rows.length) return null;
  return (
    <section class="detail-section">
      <h3 class="sub-head">{t('dish.alsoAt')}</h3>
      <ul class="also-served">
        {rows.map(({ d, place, score }) => (
          <li key={d.id}>
            <a href={hrefDish(d.placeId, d.key ?? d.id)}>
              <strong>{place!.place.name}</strong> <span class="muted">{lt(d.name) || d.nameOrig}</span>
              {d.price != null && <span class="muted"> · {formatPrice(d.price, place!.menu?.currency, lang.value)}</span>}
              {score && <span> · ★ {formatNumber(score.avg)}</span>}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
