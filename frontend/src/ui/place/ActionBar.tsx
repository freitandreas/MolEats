import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { setSaved } from '../../data/saves';
import { me, requireSignIn, savedSet } from '../../data/session';
import { t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { contrib } from '../contrib/lazy';
import { Icon, type IconName } from '../icons';
import { go } from '../router';
import { focusComposer, ratingTarget } from './state';

/** Rate · Comment · Photo · Save · Edit. Visitors see all of them; tapping one asks them to sign in. */
export function ActionBar({
  placeId,
  myRating,
  targetType = 'place',
  editHref,
  children,
}: {
  placeId: string;
  myRating: number | null;
  targetType?: 'place' | 'recipe';
  /** Recipes: only the author edits (null hides the button). */
  editHref?: string | null;
  /** More actions before Edit. */
  children?: ComponentChildren;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const saved = savedSet.value.has(`${targetType}:${placeId}`);
  const edit = editHref === undefined ? `#/place/${encodeURIComponent(placeId)}/edit` : editHref;

  const guarded = (reason: MessageKey, fn: () => void) => () => {
    if (requireSignIn(reason)) fn();
  };

  return (
    <div class="action-bar" role="toolbar" aria-label={t('actions.label')}>
      <Action
        icon="star"
        filled={myRating !== null}
        text={myRating !== null ? t('actions.yourRating', { n: myRating }) : t('actions.rate')}
        onClick={guarded(targetType === 'recipe' ? 'signin.reason.rateRecipe' : 'signin.reason.rate', () => {
          ratingTarget.value = { targetType, targetId: placeId };
          void contrib.get().catch(() => {});
        })}
      />
      <Action icon="chat" text={t('actions.comment')} onClick={() => (focusComposer.value = Date.now())} />
      <Action
        icon="image"
        text={t('actions.photo')}
        onClick={guarded('signin.reason.photo', () => {
          void contrib.get().catch(() => {}); // the image tools load while the picker is open
          fileInput.current?.click();
        })}
      />
      <Action
        icon="bookmark"
        filled={saved}
        pressed={me.value ? saved : undefined}
        text={saved ? t('save.saved') : t('save.save')}
        onClick={guarded(targetType === 'recipe' ? 'signin.reason.saveRecipe' : 'signin.reason.save', () => void setSaved(targetType, placeId, !saved))}
      />
      {children}
      {edit && <Action icon="edit" text={t('actions.edit')} onClick={guarded(targetType === 'recipe' ? 'signin.reason.editRecipe' : 'signin.reason.edit', () => go(edit))} />}
      <input
        ref={fileInput}
        class="visually-hidden"
        type="file"
        accept="image/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length) void contrib.get().then((m) => m.uploadPhotos(files, { targetType, targetId: placeId }));
        }}
      />
    </div>
  );
}

export function Action(props: { icon: IconName; text: string; onClick: () => void; filled?: boolean; pressed?: boolean }) {
  return (
    <button type="button" class={`action${props.filled ? ' is-on' : ''}`} onClick={props.onClick} aria-pressed={props.pressed}>
      <Icon name={props.icon} size={20} filled={props.filled} />
      <span>{props.text}</span>
    </button>
  );
}
