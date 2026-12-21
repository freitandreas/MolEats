import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { WINDOW_DAYS, markSeen, notes, seenAt } from '../../data/notify';
import { me, requireSignIn } from '../../data/session';
import { dishes, placeInfoById, recipeInfoById, userById } from '../../data/store';
import type { Note, NoteKind } from '../../domain/notifications';
import { formatRelative, lt, t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { Icon, type IconName } from '../icons';
import { Avatar } from './Avatar';
import { PageTop } from './ProfilePage';

type Show = 'all' | 'personal' | 'news';
const SHOWS: Show[] = ['all', 'personal', 'news'];
const ICON: Record<NoteKind, IconName> = {
  comment: 'chat', reply: 'chat', variation: 'pot', rating: 'star', place: 'pin', recipe: 'dish', menu: 'menu',
};

/** "{actor} commented on {target}" with the names in bold. */
function rich(key: MessageKey, vars: Record<string, string>): ComponentChildren {
  return t(key).split(/(\{\w+\})/).map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    return m && m[1] in vars ? <strong key={i}>{vars[m[1]]}</strong> : part;
  });
}

function targetName(n: Note): string {
  if (n.targetType === 'recipe') return lt(recipeInfoById.value.get(n.targetId)?.recipe.title) || t('notify.something');
  if (n.targetType === 'dish') {
    const [placeId, key] = n.targetId.split('.');
    const dish = dishes.value.find((d) => !d.deleted && d.placeId === placeId && d.key === key);
    const place = placeInfoById.value.get(placeId)?.place.name;
    const name = dish ? lt(dish.name) || dish.nameOrig || '' : '';
    return name ? (place ? `${name} (${place})` : name) : place || t('notify.something');
  }
  return placeInfoById.value.get(n.targetId)?.place.name || t('notify.something');
}

function href(n: Note): string {
  if (n.kind === 'variation' && n.recipeId) return `#/recipe/${encodeURIComponent(n.recipeId)}`;
  if (n.targetType === 'recipe') return `#/recipe/${encodeURIComponent(n.targetId)}`;
  if (n.targetType === 'dish') {
    const [placeId, key] = n.targetId.split('.');
    return `#/place/${encodeURIComponent(placeId)}/dish/${encodeURIComponent(key)}`;
  }
  return `#/place/${encodeURIComponent(n.targetId)}`;
}

function NoteRow({ n, unread }: { n: Note; unread: boolean }) {
  const actor = n.actorId ? userById.value.get(n.actorId) : undefined;
  const vars = { actor: actor?.name || t('notify.someone'), target: targetName(n), stars: String(n.stars ?? '') };
  if (n.kind === 'variation' && n.recipeId) vars.target = lt(recipeInfoById.value.get(n.targetId)?.recipe.title) || vars.target;
  const variationTitle = n.kind === 'variation' && n.recipeId ? lt(recipeInfoById.value.get(n.recipeId)?.recipe.title) : '';
  const at = Date.parse(n.at);
  return (
    <li>
      <a class={`note-row${unread ? ' is-unread' : ''}`} href={href(n)}>
        <Avatar userId={actor?.id} name={actor?.name} photoId={actor?.avatarPhotoId} parts={actor?.avatar} size={36} />
        <span class="note-body">
          <span class="note-line">{rich(`notify.line.${n.kind}` as MessageKey, vars)}</span>
          {n.text && n.kind !== 'variation' && <span class="note-text">{t('notify.quote', { text: n.text })}</span>}
          {variationTitle && <span class="note-text">{variationTitle}</span>}
          <span class="note-meta">
            <Icon name={ICON[n.kind]} size={14} />
            <time dateTime={n.at} title={new Date(at).toLocaleString()}>
              {formatRelative(at)}
            </time>
            {unread && <span class="visually-hidden">{t('notify.unread')}</span>}
          </span>
        </span>
      </a>
    </li>
  );
}

/** The notification centre: what happened on the member's contributions, and what is new in the group. */
export function NotificationsPage() {
  const m = me.value;
  const [show, setShow] = useState<Show>('all');
  // what was unread when the page opened stays marked during the visit
  const before = useRef<string | null>(null);
  if (m && before.current === null) before.current = seenAt.value;
  const list = notes.value;
  useEffect(() => {
    if (m) markSeen();
  }, [m?.id, list[0]?.at]);

  if (!m) {
    return (
      <div class="detail page notify-page">
        <PageTop />
        <h1>
          <Icon name="bell" /> {t('notify.title')}
        </h1>
        <p>{t('notify.signedOut')}</p>
        <button type="button" class="btn btn-primary" onClick={() => requireSignIn('signin.reason.notify')}>
          {t('account.signIn')}
        </button>
      </div>
    );
  }

  const shown = list.filter((n) => show === 'all' || (show === 'personal') === n.personal);
  const counts = { all: list.length, personal: list.filter((n) => n.personal).length, news: list.filter((n) => !n.personal).length };
  return (
    <div class="detail page notify-page">
      <PageTop />
      <h1>
        <Icon name="bell" /> {t('notify.title')}
      </h1>
      <div class="segmented" role="group" aria-label={t('notify.show')}>
        {SHOWS.map((s) => (
          <button type="button" key={s} class={show === s ? 'active' : ''} aria-pressed={show === s} onClick={() => setShow(s)}>
            {t(`notify.show.${s}` as MessageKey)} <span class="muted">{counts[s]}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul class="note-list">
          {shown.map((n) => (
            <NoteRow key={n.id} n={n} unread={n.at > (before.current ?? '')} />
          ))}
        </ul>
      ) : (
        <p class="empty">{t(show === 'news' ? 'notify.emptyNews' : 'notify.empty')}</p>
      )}
      <p class="muted small">
        {t('notify.window', { n: WINDOW_DAYS })} <a href="#/me">{t('notify.emailSettings')}</a>
      </p>
    </div>
  );
}
