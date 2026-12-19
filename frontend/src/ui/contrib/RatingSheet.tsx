import { useState } from 'preact/hooks';
import { me } from '../../data/session';
import { placeInfoById, ratingsByTarget } from '../../data/store';
import { newClientId, optimistic, write } from '../../data/write';
import { DIET_LABELS } from '../../domain/labels';
import { errorText } from '../../errors';
import { label, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { DIETS, type Diet, type Rating } from '../../types';
import { Sheet } from '../common';
import { showNotice } from '../notice';
import { ratingTarget } from '../place/state';

const DETAILS = ['food', 'value', 'service', 'ambience'] as const;

/** 1–5 as five toggle buttons (a radio group). Tapping the chosen star again clears an optional score. */
export function StarInput(props: { value: number | null; onChange: (v: number | null) => void; label: string; optional?: boolean }) {
  return (
    <div class="star-input" role="radiogroup" aria-label={props.label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={props.value === n}
          aria-label={t('rating.stars', { n })}
          class={props.value !== null && n <= props.value ? 'on' : ''}
          onClick={() => props.onChange(props.optional && props.value === n ? null : n)}
        >
          ★
        </button>
      ))}
    </div>
  );
}

/** Rendered by App while ratingTarget is set. */
export function RatingSheet() {
  const target = ratingTarget.value;
  const m = me.value;
  if (!target || !m) return null;
  const mine = (ratingsByTarget.value.get(`${target.targetType}:${target.targetId}`) ?? []).find((r) => r.userId === m.id);
  const name = placeInfoById.value.get(target.targetId)?.place.name ?? '';
  return <RatingForm key={`${target.targetId}`} targetId={target.targetId} name={name} mine={mine} userId={m.id} />;
}

function RatingForm({ targetId, name, mine, userId }: { targetId: string; name: string; mine?: Rating; userId: string }) {
  const [overall, setOverall] = useState<number | null>(mine?.overall ?? null);
  const [details, setDetails] = useState<Record<string, number>>({ ...(mine?.details ?? {}) });
  const [diets, setDiets] = useState<Partial<Record<Diet, number>>>({ ...(mine?.diets ?? {}) });
  const [more, setMore] = useState(!!mine && (Object.keys(mine.details ?? {}).length > 0 || Object.keys(mine.diets ?? {}).length > 0));
  const [error, setError] = useState('');
  const close = () => (ratingTarget.value = null);

  function setScore<T extends Record<string, number>>(obj: T, key: string, v: number | null): T {
    const next = { ...obj } as Record<string, number>;
    if (v === null) delete next[key];
    else next[key] = v;
    return next as T;
  }

  async function save() {
    if (overall === null) return setError(t('rating.needOverall'));
    const clientId = newClientId();
    const now = new Date().toISOString();
    const row: Rating = {
      ...(mine ?? { id: `r${clientId.slice(0, 16)}`, createdAt: now, createdBy: userId }),
      targetType: 'place',
      targetId,
      userId,
      overall,
      details: Object.keys(details).length ? details : undefined,
      diets: Object.keys(diets).length ? diets : undefined,
      updatedAt: now,
    };
    const undo = optimistic('Ratings', [{ ...row, pending: true } as Rating]);
    close();
    try {
      await write('rating.set', { targetType: 'place', targetId, overall, details, diets, clientId });
    } catch (e) {
      undo();
      showNotice(errorText(e), 'error');
    }
  }

  async function remove() {
    if (!mine) return;
    const undo = optimistic('Ratings', [{ id: mine.id, deleted: true }]);
    close();
    try {
      await write('rating.delete', { targetType: 'place', targetId });
    } catch (e) {
      undo();
      showNotice(errorText(e), 'error');
    }
  }

  return (
    <Sheet
      open
      onClose={close}
      title={t('rating.title', { name })}
      footer={
        <div class="form-actions">
          {mine && (
            <button type="button" class="btn danger" onClick={() => void remove()}>
              {t('rating.remove')}
            </button>
          )}
          <span class="grow" />
          <button type="button" class="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="button" class="btn btn-primary" onClick={() => void save()}>
            {t('common.save')}
          </button>
        </div>
      }
    >
      <div class="rating-form">
        <div class="rating-row rating-main">
          <span>{t('rating.overall')}</span>
          <StarInput value={overall} onChange={(v) => (setOverall(v), setError(''))} label={t('rating.overall')} />
        </div>
        {error && (
          <p class="form-error" role="alert">
            {error}
          </p>
        )}
        {!more ? (
          <button type="button" class="link-btn" onClick={() => setMore(true)}>
            {t('rating.more')}
          </button>
        ) : (
          <>
            <h3 class="sub-head">{t('rating.detailsHead')}</h3>
            {DETAILS.map((k) => (
              <div class="rating-row" key={k}>
                <span>{t(`rating.detail.${k}` as MessageKey)}</span>
                <StarInput optional value={details[k] ?? null} onChange={(v) => setDetails(setScore(details, k, v))} label={t(`rating.detail.${k}` as MessageKey)} />
              </div>
            ))}
            <h3 class="sub-head">{t('rating.dietsHead')}</h3>
            <p class="muted small">{t('rating.dietsHint')}</p>
            {DIETS.map((k) => (
              <div class="rating-row" key={k}>
                <span>{label(DIET_LABELS, k)}</span>
                <StarInput optional value={diets[k] ?? null} onChange={(v) => setDiets(setScore(diets as Record<string, number>, k, v))} label={label(DIET_LABELS, k)} />
              </div>
            ))}
          </>
        )}
      </div>
    </Sheet>
  );
}
