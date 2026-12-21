import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { me, requireSignIn } from '../../data/session';
import { commentsByTarget, photosByTarget, userById } from '../../data/store';
import { send as sendChange, waitingRowIds } from '../../data/outbox';
import { newClientId } from '../../data/write';
import { errorText } from '../../errors';
import { formatDate, formatRelative, t } from '../../i18n';
import type { Comment } from '../../types';
import { Avatar } from '../account/Avatar';
import { contrib } from '../contrib/lazy';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { PhotoGrid } from './Photos';
import { focusComposer } from './state';

const MAX_LEN = 2000;
const MAX_PHOTOS = 4;
const RECENT_MS = 7 * 24 * 3600 * 1000;

/** First words of a comment, for the list of waiting changes. */
const shortText = (s: string) => (s.length > 40 ? `${s.slice(0, 39).trimEnd()}…` : s);
const draftKey = (targetKey: string, parentId?: string) => `moleats.draft.${targetKey}${parentId ? `.${parentId}` : ''}`;
function readDraft(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}
function writeDraft(key: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}

interface Thread {
  root: Comment | null; // null: the comment was deleted but has replies
  rootId: string;
  replies: Comment[];
}

/** Threads newest first; replies oldest first under their comment. */
function threadsOf(list: Comment[]): Thread[] {
  const roots = new Map<string, Comment>();
  const replies = new Map<string, Comment[]>();
  for (const c of list) {
    if (c.parentId) (replies.get(c.parentId) ?? replies.set(c.parentId, []).get(c.parentId)!).push(c);
    else roots.set(c.id, c);
  }
  const at = (c: Comment) => c.createdAt ?? '';
  const threads: Thread[] = [...roots.values()].map((root) => ({ root, rootId: root.id, replies: replies.get(root.id) ?? [] }));
  for (const [id, rs] of replies) if (!roots.has(id)) threads.push({ root: null, rootId: id, replies: rs });
  for (const th of threads) th.replies.sort((a, b) => at(a).localeCompare(at(b)));
  const latest = (th: Thread) => (th.root ? at(th.root) : at(th.replies[0]));
  return threads.sort((a, b) => latest(b).localeCompare(latest(a)));
}

type Target = 'place' | 'dish' | 'recipe';
/** Draws comments the app wrote itself (e.g. "variation"); null falls back to the plain text. */
export type SpecialComment = (c: Comment) => ComponentChildren | null;

export function CommentsSection({ targetType, targetId, focusable = true, special }: { targetType: Target; targetId: string; focusable?: boolean; special?: SpecialComment }) {
  const key = `${targetType}:${targetId}`;
  const list = commentsByTarget.value.get(key) ?? [];
  const threads = useMemo(() => threadsOf(list), [list]);
  const [replyTo, setReplyTo] = useState<string | null>(null);

  return (
    <div class="comments">
      <Composer targetType={targetType} targetId={targetId} autoFocusSignal={focusable} />
      {threads.length === 0 ? (
        <p class="muted">{t('place.commentsNone')}</p>
      ) : (
        <ul class="thread-list">
          {threads.map((th) => (
            <li key={th.rootId} class="thread">
              {th.root ? <CommentItem c={th.root} special={special} onReply={() => setReplyTo(th.rootId)} /> : <p class="comment-gone muted">{t('comments.deleted')}</p>}
              {(th.replies.length > 0 || replyTo === th.rootId) && (
                <ul class="replies">
                  {th.replies.map((r) => (
                    <li key={r.id}>
                      <CommentItem c={r} special={special} onReply={() => setReplyTo(th.rootId)} />
                    </li>
                  ))}
                  {replyTo === th.rootId && (
                    <li>
                      <Composer targetType={targetType} targetId={targetId} parentId={th.rootId} onDone={() => setReplyTo(null)} />
                    </li>
                  )}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CommentItem({ c, onReply, special }: { c: Comment; onReply: () => void; special?: SpecialComment }) {
  const u = c.createdBy ? userById.value.get(c.createdBy) : undefined;
  const m = me.value;
  const mine = !!m && m.id === c.createdBy;
  const canDelete = !c.pending && !!m && (mine || m.role === 'admin');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const photos = photosByTarget.value.get(`comment:${c.id}`) ?? [];
  const created = c.createdAt ? new Date(c.createdAt).getTime() : NaN;
  const when = Number.isNaN(created) ? '' : Date.now() - created < RECENT_MS ? formatRelative(created) : formatDate(c.createdAt);
  const edited = !!c.updatedAt && !!c.createdAt && c.updatedAt !== c.createdAt;

  async function remove() {
    if (!confirm(t('comments.deleteConfirm'))) return;
    setBusy(true);
    try {
      const r = await sendChange('comment.delete', { id: c.id }, {
        kind: 'comment',
        label: t('outbox.label.commentDeleted', { text: shortText(c.text ?? '') }),
        show: [{ table: 'Comments', rows: [{ id: c.id, deleted: true }] }],
      });
      if (r.queued) showNotice(t('outbox.queued'));
    } catch (e) {
      showNotice(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article class={`comment${c.pending ? ' is-pending' : ''}`}>
      <Avatar userId={c.createdBy} name={u?.name} photoId={u?.avatarPhotoId} size={32} />
      <div class="comment-body">
        <header class="comment-head">
          <strong>{u?.name ?? t('common.formerMember')}</strong>
          <span class="muted small">
            {c.pending ? (waitingRowIds.value.has(c.id) ? t('outbox.waitingShort') : t('comments.sending')) : when}
            {edited && !c.pending ? ` · ${t('comments.edited')}` : ''}
          </span>
        </header>
        {editing ? (
          <EditBox c={c} onDone={() => setEditing(false)} />
        ) : (
          ((c.kind && c.kind !== 'comment' ? special?.(c) : null) ?? <p class="comment-text">{c.text}</p>)
        )}
        <PhotoGrid photos={photos} uploadKey={`comment:${c.id}`} size="sm" />
        {!editing && !c.pending && (
          <div class="comment-actions">
            <button type="button" class="link-btn" onClick={() => requireSignIn('signin.reason.comment') && onReply()}>
              {t('comments.reply')}
            </button>
            {mine && (!c.kind || c.kind === 'comment') && (
              <button type="button" class="link-btn" onClick={() => setEditing(true)}>
                {t('comments.edit')}
              </button>
            )}
            {canDelete && (
              <button type="button" class="link-btn danger" disabled={busy} onClick={() => void remove()}>
                {t('comments.delete')}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function EditBox({ c, onDone }: { c: Comment; onDone: () => void }) {
  const [text, setText] = useState(c.text ?? '');
  const [busy, setBusy] = useState(false);
  async function save(e: Event) {
    e.preventDefault();
    const value = text.trim();
    if (!value || value === c.text) return onDone();
    setBusy(true);
    try {
      const r = await sendChange('comment.update', { id: c.id, text: value }, {
        kind: 'comment',
        label: t('outbox.label.commentEdited', { text: shortText(value) }),
        show: [{ table: 'Comments', rows: [{ ...c, text: value, updatedAt: new Date().toISOString() } as Comment] }],
        text: value,
      });
      if (r.queued) showNotice(t('outbox.queued'));
      onDone();
    } catch (err) {
      showNotice(errorText(err), 'error');
      setBusy(false);
    }
  }
  return (
    <form class="comment-edit" onSubmit={(e) => void save(e)}>
      <textarea value={text} maxLength={MAX_LEN} rows={3} onInput={(e) => setText(e.currentTarget.value)} aria-label={t('comments.edit')} autoFocus />
      <div class="form-actions">
        <button type="button" class="btn" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <button type="submit" class="btn btn-primary" disabled={busy || !text.trim()}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

function Composer(props: { targetType: Target; targetId: string; parentId?: string; onDone?: () => void; autoFocusSignal?: boolean }) {
  const targetKey = `${props.targetType}:${props.targetId}`;
  const storageKey = draftKey(targetKey, props.parentId);
  const [text, setText] = useState(() => readDraft(storageKey));
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const m = me.value;

  const filesRef = useRef(files);
  filesRef.current = files;
  const focusSeen = useRef(focusComposer.peek());

  useEffect(() => setText(readDraft(storageKey)), [storageKey]);
  useEffect(() => () => filesRef.current.forEach((f) => URL.revokeObjectURL(f.url)), []);
  useEffect(() => {
    if (props.parentId) area.current?.focus();
  }, []);
  useEffect(() => {
    if (!props.autoFocusSignal || focusComposer.value === focusSeen.current) return;
    focusSeen.current = focusComposer.value;
    if (!requireSignIn('signin.reason.comment')) return;
    const el = area.current;
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  }, [focusComposer.value]);

  if (!m) {
    if (props.parentId) return null;
    return (
      <button type="button" class="composer-placeholder" onClick={() => requireSignIn('signin.reason.comment')}>
        <Icon name="chat" /> {t('comments.placeholder')}
      </button>
    );
  }

  function addFiles(list: File[]) {
    const room = MAX_PHOTOS - files.length;
    if (list.length > room) showNotice(t('comments.maxPhotos', { n: MAX_PHOTOS }), 'error');
    const added = list.slice(0, Math.max(0, room)).map((file) => ({ file, url: URL.createObjectURL(file) }));
    if (added.length) {
      setFiles([...files, ...added]);
      void contrib.get().catch(() => {});
    }
  }

  async function send(e: Event) {
    e.preventDefault();
    const value = text.trim();
    if (!value || !m) return;
    const clientId = newClientId();
    const id = `c${clientId.slice(0, 16)}`;
    const now = new Date().toISOString();
    const row: Comment = {
      id,
      targetType: props.targetType,
      targetId: props.targetId,
      kind: 'comment',
      text: value,
      createdAt: now,
      createdBy: m.id,
      updatedAt: now,
      pending: true,
      ...(props.parentId ? { parentId: props.parentId } : {}),
    };
    const attach = files.map((f) => f.file);
    files.forEach((f) => URL.revokeObjectURL(f.url));
    setText('');
    setFiles([]);
    writeDraft(storageKey, '');
    props.onDone?.();
    try {
      const r = await sendChange(
        'comment.create',
        { targetType: props.targetType, targetId: props.targetId, parentId: props.parentId, text: value, clientId },
        { kind: 'comment', label: t('outbox.label.comment', { text: shortText(value) }), show: [{ table: 'Comments', rows: [row] }], text: value },
      );
      if (r.queued && !attach.length) showNotice(t('outbox.queued'));
      if (attach.length) {
        const mod = await contrib.get();
        await mod.uploadPhotos(attach, { targetType: 'comment', targetId: (!r.queued && r.result.id) || id });
      }
    } catch (err) {
      writeDraft(storageKey, value); // keep the text so nothing is lost
      showNotice(`${t('comments.notSent')} ${errorText(err)}`, 'error');
    }
  }

  return (
    <form class={`composer${props.parentId ? ' composer-reply' : ''}`} onSubmit={(e) => void send(e)}>
      {!props.parentId && <Avatar userId={m.id} name={m.name} photoId={m.avatarPhotoId} size={32} />}
      <div class="composer-main">
        <textarea
          ref={area}
          value={text}
          rows={props.parentId ? 2 : 3}
          maxLength={MAX_LEN}
          placeholder={props.parentId ? t('comments.replyPlaceholder') : t('comments.placeholder')}
          aria-label={props.parentId ? t('comments.replyPlaceholder') : t('comments.placeholder')}
          onInput={(e) => {
            setText(e.currentTarget.value);
            writeDraft(storageKey, e.currentTarget.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send(e);
            if (e.key === 'Escape' && props.parentId && !text.trim()) props.onDone?.();
          }}
        />
        {files.length > 0 && (
          <ul class="composer-files">
            {files.map((f, i) => (
              <li key={f.url}>
                <img src={f.url} alt="" width={56} height={56} />
                <button
                  type="button"
                  class="icon-btn"
                  aria-label={t('photos.remove')}
                  onClick={() => {
                    URL.revokeObjectURL(f.url);
                    setFiles(files.filter((_, j) => j !== i));
                  }}
                >
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div class="composer-bar">
          <button type="button" class="icon-btn" onClick={() => picker.current?.click()} aria-label={t('comments.attach')} title={t('comments.attach')}>
            <Icon name="image" />
          </button>
          <span class="muted small">{text.length > MAX_LEN - 200 ? `${text.length}/${MAX_LEN}` : ''}</span>
          {props.parentId && (
            <button type="button" class="btn" onClick={props.onDone}>
              {t('common.cancel')}
            </button>
          )}
          <button type="submit" class="btn btn-primary" disabled={!text.trim()}>
            <Icon name="send" size={18} /> {props.parentId ? t('comments.sendReply') : t('comments.send')}
          </button>
        </div>
        <input
          ref={picker}
          class="visually-hidden"
          type="file"
          accept="image/*"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const picked = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            addFiles(picked);
          }}
        />
      </div>
    </form>
  );
}
