import { useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { updateMe } from '../../data/session';
import { applyWritten } from '../../data/sync';
import { errorText } from '../../errors';
import { t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import type { AvatarParts, Me, Photo, User } from '../../types';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { ACCESSORIES, AvatarArt, BACKGROUNDS, CHARACTERS, FACES, TINTS, randomAvatar } from './avatarArt';

/** The public part of the own account, put into the local copy right after a change. */
export const publicUser = (m: Me): User => ({
  id: m.id,
  rev: m.rev,
  name: m.name,
  avatarPhotoId: m.avatarPhotoId || undefined,
  avatar: m.avatar ?? undefined,
  role: m.role,
});

/** Saves the profile change and puts the answer into the local copy. */
export async function saveAvatar(avatar: AvatarParts | null): Promise<void> {
  const res = await callApi<{ me: Me; photos?: Photo[] }>('profile.update', { avatar });
  if (res.photos?.length) applyWritten('Photos', res.photos);
  applyWritten('Users', [publicUser(res.me)]);
  updateMe(res.me);
}

type Part = keyof AvatarParts;

/** Pick a food character, face, colours and an accessory; saved as the profile picture. */
export function AvatarMaker({ start, onDone }: { start?: AvatarParts | null; onDone: () => void }) {
  const [p, setP] = useState<AvatarParts>(() => start ?? randomAvatar());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (part: Part, i: number) =>
    setP((cur) => {
      if (part !== 'char') return { ...cur, [part]: i };
      // A character in its own colour stays natural when switching; a chosen colour is kept.
      const natural = cur.tint === CHARACTERS[cur.char]?.tint;
      return { ...cur, char: i, tint: natural ? CHARACTERS[i].tint : cur.tint };
    });

  async function save() {
    setBusy(true);
    setError('');
    try {
      await saveAvatar(p);
      showNotice(t('avatar.saved'));
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const row = (part: Part, title: MessageKey, count: number, label: (i: number) => string, thumb: (i: number) => AvatarParts) => (
    <fieldset class="maker-row">
      <legend>{t(title)}</legend>
      <div class="maker-options">
        {Array.from({ length: count }, (_, i) => (
          <button
            type="button"
            key={i}
            class={`maker-option${p[part] === i ? ' is-active' : ''}`}
            aria-pressed={p[part] === i}
            aria-label={label(i)}
            title={label(i)}
            onClick={() => set(part, i)}
          >
            <AvatarArt parts={thumb(i)} size={52} />
          </button>
        ))}
      </div>
    </fieldset>
  );

  const swatches = (part: Part, title: MessageKey, colors: string[]) => (
    <fieldset class="maker-row">
      <legend>{t(title)}</legend>
      <div class="maker-swatches">
        {colors.map((c, i) => (
          <button
            type="button"
            key={c}
            class={`maker-swatch${p[part] === i ? ' is-active' : ''}`}
            style={{ background: c }}
            aria-pressed={p[part] === i}
            aria-label={`${t(title)} ${i + 1}`}
            onClick={() => set(part, i)}
          />
        ))}
      </div>
    </fieldset>
  );

  return (
    <section class="avatar-maker detail-section" aria-label={t('avatar.title')}>
      <h2>{t('avatar.title')}</h2>
      <div class="maker-top">
        <AvatarArt parts={p} size={128} class="avatar maker-preview" />
        <div class="maker-actions">
          <button type="button" class="btn" onClick={() => setP(randomAvatar())}>
            <Icon name="dice" size={18} /> {t('avatar.random')}
          </button>
          <button type="button" class="btn btn-primary" disabled={busy} onClick={() => void save()}>
            {busy ? <span class="spinner" aria-hidden="true" /> : <Icon name="check" size={18} />} {t('avatar.use')}
          </button>
          <button type="button" class="btn btn-ghost" disabled={busy} onClick={onDone}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}
      {row('char', 'avatar.character', CHARACTERS.length, (i) => t(`avatar.char.${CHARACTERS[i].key}` as MessageKey), (i) => ({ ...p, char: i, tint: CHARACTERS[i].tint, acc: 0 }))}
      {swatches('tint', 'avatar.colour', TINTS)}
      {row('face', 'avatar.face', FACES.length, (i) => t(`avatar.face.${FACES[i].key}` as MessageKey), (i) => ({ ...p, face: i, acc: 0 }))}
      {row('acc', 'avatar.extra', ACCESSORIES.length, (i) => t(`avatar.acc.${ACCESSORIES[i].key}` as MessageKey), (i) => ({ ...p, acc: i }))}
      {swatches('bg', 'avatar.background', BACKGROUNDS)}
    </section>
  );
}
