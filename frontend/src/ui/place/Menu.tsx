import { useState } from 'preact/hooks';
import { requireSignIn } from '../../data/session';
import { dishScoreByRef, filters, photosByTarget, userById } from '../../data/store';
import { dietFlag, dishPriceChange, dishRef, formatPrice, menuPriceChanges, menuSections, recommended, type DishScore } from '../../domain/dishes';
import { DIET_LABELS } from '../../domain/labels';
import { coverPhoto, photoUrl } from '../../domain/photos';
import type { PlaceInfo } from '../../domain/places';
import { formatDate, formatNumber, label, lang, lt, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { DIETS, type Diet, type Dish, type Menu } from '../../types';
import { ChangeBadge, pctText } from '../change';
import { safeUrl } from '../common';
import { contrib } from '../contrib/lazy';
import { Icon } from '../icons';
import { go, hrefDish, hrefMenuImport } from '../router';

/** Short diet marks on dish rows (same in both languages, explained in the legend). */
export const DIET_MARK: Record<Diet, string> = { vegan: 'VG', vegetarian: 'V', gluten_free: 'GF', lactose_free: 'LF', halal: 'H' };
const OPEN_ALL_UP_TO = 30;
const OUTDATED_MS = 365 * 24 * 3600 * 1000;

/** "was €12.90 (Nov 2026)" for a dish whose price changed. */
export function wasText(dish: Dish, currency: string | undefined): string {
  const price = formatPrice(dish.prevPrice, currency, lang.value);
  return dish.prevAt ? t('menu.wasPrice', { price, date: formatMenuDate(dish.prevAt) }) : t('menu.wasPriceNoDate', { price });
}

/** "12 dishes dearer (on average +8 %), 2 cheaper (−5 %)" */
export function changesText(c: { up: number; down: number; upAvg: number; downAvg: number }): string {
  const part = (base: string, n: number, avg: number) => t(`${base}.${n === 1 ? 'one' : 'other'}` as MessageKey, { n, pct: pctText(avg) });
  return [c.up ? part('menu.changesUp', c.up, c.upAvg) : '', c.down ? part('menu.changesDown', c.down, c.downAvg) : ''].filter(Boolean).join(', ');
}

/** "2026" / "Nov 2026" / "2 Nov 2026". */
export function formatMenuDate(d: string | undefined): string {
  if (!d) return '';
  const [y, m] = d.split('-');
  if (!m) return y;
  if (d.length === 7) {
    return new Intl.DateTimeFormat(lang.value === 'de' ? 'de-AT' : 'en-GB', { month: 'short', year: 'numeric' }).format(new Date(Number(y), Number(m) - 1, 15));
  }
  return formatDate(d);
}

const menuAge = (menu: Menu) => Date.now() - new Date(menu.menuDate ?? menu.createdAt ?? '').getTime();

export function MenuSection({ info }: { info: PlaceInfo }) {
  const p = info.place;
  const menu = info.menu;
  const [diet, setDiet] = useState<Diet | ''>(() => filters.value.diets[0] ?? '');
  const start = () => {
    if (!requireSignIn('signin.reason.menu')) return;
    void contrib.get().catch(() => {});
    go(hrefMenuImport(p.id));
  };

  if (!menu || !info.dishes.length) {
    return (
      <section class="detail-section" id="menu">
        <h2>{t('place.menu')}</h2>
        <p class="muted">{t('place.menuNone')}</p>
        <button type="button" class="btn" onClick={start}>
          <Icon name="menu" /> {t('menu.import')}
        </button>
        <p class="muted small">{t('menu.importHint')}</p>
      </section>
    );
  }

  const scores = dishScoreByRef.value;
  const shown = diet ? info.dishes.filter((d) => dietFlag(d, diet) === 'yes' || dietFlag(d, diet) === 'on_request') : info.dishes;
  const sections = menuSections(shown, lang.value);
  const best = recommended(shown, scores).slice(0, 5);
  const by = menu.createdBy ? userById.value.get(menu.createdBy)?.name : undefined;
  const sources = (menu.sources ?? []).filter((s) => safeUrl(s.url));
  const openAll = shown.length <= OPEN_ALL_UP_TO || !!diet;
  const changes = menuPriceChanges(info.dishes);

  return (
    <section class="detail-section" id="menu">
      <div class="section-head">
        <h2>{t('place.menu')}</h2>
        <button type="button" class="link-btn" onClick={start}>
          {t('menu.update')}
        </button>
      </div>
      <p class="menu-meta muted small">
        {[
          tn('menu.dishes', info.dishes.length),
          menu.menuDate ? t('menu.dated', { date: formatMenuDate(menu.menuDate) }) : '',
          t(`menu.method.${menu.method ?? 'manual'}` as MessageKey),
          t('menu.importedBy', { name: by ?? t('common.formerMember'), date: formatDate(menu.createdAt) }),
        ]
          .filter(Boolean)
          .join(' · ')}
        {menuAge(menu) > OUTDATED_MS && <strong class="menu-old"> · {t('place.outdated')}</strong>}
      </p>
      {sources.length > 0 && (
        <details class="menu-sources small">
          <summary>{tn('menu.sources', sources.length)}</summary>
          <ul>
            {sources.map((s, i) => (
              <li key={i}>
                <a href={safeUrl(s.url)!} target="_blank" rel="noopener noreferrer">
                  {hostOf(s.url!)}
                </a>
                {s.note ? ` – ${s.note}` : ''}
                {s.date ? ` (${formatMenuDate(s.date)})` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}

      {changes && (
        <p class="menu-changes small">
          <Icon name="trend" size={14} /> <span>{t('menu.changesIntro')} {changesText(changes)}.</span>
        </p>
      )}

      <label class="select menu-diet">
        <span class="select-label">{t('menu.show')}</span>
        <select value={diet} onChange={(e) => setDiet(e.currentTarget.value as Diet | '')}>
          <option value="">{t('menu.allDishes')}</option>
          {DIETS.map((d) => (
            <option key={d} value={d}>
              {label(DIET_LABELS, d)}
            </option>
          ))}
        </select>
      </label>
      {diet && <p class="muted small">{tn('menu.fitting', shown.length)}</p>}

      {best.length > 0 && (
        <div class="menu-best">
          <h3 class="sub-head">{t('menu.recommended')}</h3>
          <ul class="dish-list">
            {best.map((d) => (
              <DishRow key={d.id} dish={d} currency={menu.currency} score={scores.get(dishRef(d))} />
            ))}
          </ul>
        </div>
      )}

      {sections.map((sec) => (
        <details class="menu-group" key={sec.title} open={openAll}>
          <summary>
            <span>{sec.title || t('menu.otherDishes')}</span> <span class="muted small">{sec.dishes.length}</span>
          </summary>
          <ul class="dish-list">
            {sec.dishes.map((d) => (
              <DishRow key={d.id} dish={d} currency={menu.currency} score={scores.get(dishRef(d))} />
            ))}
          </ul>
        </details>
      ))}

      <p class="menu-legend muted small">
        {DIETS.map((d) => `${DIET_MARK[d]} ${label(DIET_LABELS, d)}`).join(' · ')} · <span class="diet-mark is-request">VG</span> {t('menu.onRequest')}
      </p>
      <p class="menu-disclaimer muted small">{t('menu.disclaimer')}</p>
    </section>
  );
}

function DishRow({ dish, currency, score }: { dish: Dish; currency?: string; score?: DishScore }) {
  const name = lt(dish.name) || dish.nameOrig || '';
  const orig = dish.nameOrig && dish.nameOrig.toLowerCase() !== name.toLowerCase() ? dish.nameOrig : '';
  const desc = lt(dish.description);
  const thumb = dishThumb(dish);
  const change = dishPriceChange(dish);
  return (
    <li>
      <a class={`dish-row${thumb ? ' has-thumb' : ''}`} href={hrefDish(dish.placeId, dish.key ?? dish.id)}>
        {thumb && <img class="dish-thumb" src={thumb} alt="" width={48} height={48} loading="lazy" decoding="async" referrerpolicy="no-referrer" />}
        <span class="dish-main">
          <span class="dish-name">{name}</span>
          {orig && <span class="dish-orig">{orig}</span>}
          {desc && <span class="dish-desc">{desc}</span>}
          <DietMarks dish={dish} />
        </span>
        <span class="dish-side">
          <span class="dish-price">{formatPrice(dish.price, currency, lang.value)}</span>
          {change !== null && <ChangeBadge change={change} title={wasText(dish, currency)} />}
          {score && (
            <span class="dish-score" title={tn('rating.count', score.count)}>
              ★ {formatNumber(score.avg)} <small>({score.count})</small>
            </span>
          )}
        </span>
      </a>
    </li>
  );
}

/** A photo of the dish here (members' or from the restaurant's website), else its Wikipedia picture. */
function dishThumb(dish: Dish): string | null {
  const own = coverPhoto(photosByTarget.value.get(`dish:${dishRef(dish)}`) ?? []);
  if (own) return photoUrl(own, 128);
  return dish.image && /^https:\/\/upload\.wikimedia\.org\/[^\s"'<>]+$/.test(dish.image) ? dish.image : null;
}

/** Vegan implies vegetarian and lactose-free, so those are not repeated. */
export function DietMarks({ dish }: { dish: Dish }) {
  const vegan = dietFlag(dish, 'vegan') === 'yes';
  const marks = DIETS.filter((d) => {
    const f = dietFlag(dish, d);
    if (f !== 'yes' && f !== 'on_request') return false;
    return !(vegan && (d === 'vegetarian' || d === 'lactose_free'));
  });
  if (!marks.length) return null;
  return (
    <span class="diet-marks">
      {marks.map((d) => {
        const request = dietFlag(dish, d) === 'on_request';
        return (
          <abbr key={d} class={`diet-mark${request ? ' is-request' : ''}`} title={`${label(DIET_LABELS, d)}${request ? ` (${t('menu.onRequest')})` : ''}`}>
            {DIET_MARK[d]}
          </abbr>
        );
      })}
    </span>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
