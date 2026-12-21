import { useEffect, useRef, useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { endSession, isAdmin, me, requireSignIn, updateMe } from '../../data/session';
import { clearOutbox, waiting } from '../../data/outbox';
import { applyWritten } from '../../data/sync';
import { errorText } from '../../errors';
import { lang, t, tn } from '../../i18n';
import type { Lang, Me, Photo } from '../../types';
import { setLanguage } from './language';
import { Icon } from '../icons';
import { jpegFromFile } from '../imageFile';
import { showNotice } from '../notice';
import { back, go } from '../router';
import { Avatar } from './Avatar';
import { AvatarMaker, publicUser, saveAvatar } from './AvatarMaker';
import { syncChunk } from '../sync/lazy';
import { NotifySettingsSection } from './NotifySettings';

export function ProfilePage() {
  const m = me.value;
  const [name, setName] = useState(m?.name ?? '');
  const [busy, setBusy] = useState<'' | 'name' | 'photo' | 'signout'>('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (m) setName(m.name);
  }, [m?.name]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  if (!m) {
    return (
      <div class="detail page">
        <PageTop />
        <h1>{t('profile.title')}</h1>
        <p class="muted">{t('profile.notSignedIn')}</p>
        <button type="button" class="btn btn-primary" onClick={() => requireSignIn()}>
          {t('account.signIn')}
        </button>
      </div>
    );
  }

  async function saveName(e: Event) {
    e.preventDefault();
    setBusy('name');
    setError('');
    try {
      const res = await callApi<{ me: Me }>('profile.update', { name });
      updateMe(res.me);
      applyWritten('Users', [publicUser(res.me)]);
      showNotice(t('profile.saved'));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy('');
    }
  }

  async function changePhoto(file: File | undefined) {
    if (!file) return;
    setBusy('photo');
    setError('');
    try {
      const jpeg = await jpegFromFile(file, { maxSide: 512, square: true, quality: 0.85 });
      setPreview(jpeg.previewUrl);
      const res = await callApi<{ me: Me; photos: Photo[] }>('profile.avatar', { image: jpeg.base64 }, 60_000);
      applyWritten('Photos', res.photos);
      applyWritten('Users', [publicUser(res.me)]);
      updateMe(res.me);
    } catch (err) {
      setPreview(null);
      setError(errorText(err));
    } finally {
      setBusy('');
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function removePhoto() {
    setBusy('photo');
    setError('');
    try {
      if (m?.avatar && !m.avatarPhotoId) {
        await saveAvatar(null);
      } else {
        const res = await callApi<{ me: Me; photos: Photo[] }>('profile.avatar', { remove: true });
        setPreview(null);
        applyWritten('Photos', res.photos);
        applyWritten('Users', [publicUser(res.me)]);
        updateMe(res.me);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy('');
    }
  }

  async function signOut(all: boolean) {
    if (all && !confirm(t('profile.signOutAllConfirm'))) return;
    const unsent = waiting.value.length;
    if (unsent && !confirm(tn('outbox.signOutConfirm', unsent))) return;
    setBusy('signout');
    try {
      await callApi(all ? 'auth.signOutAll' : 'auth.signOut');
    } catch {
      /* signing out locally is what matters; the session also expires on its own */
    }
    clearOutbox();
    endSession();
    setBusy('');
    showNotice(t('profile.signedOut'));
    go('#/');
  }

  const hasPhoto = !!(preview || m.avatarPhotoId);
  const hasPicture = hasPhoto || !!m.avatar;
  return (
    <div class="detail page">
      <PageTop />
      <h1>{t('profile.title')}</h1>

      <section class="profile-head">
        <div class={`avatar-edit${busy === 'photo' ? ' is-busy' : ''}`}>
          <Avatar userId={m.id} name={m.name} photoId={m.avatarPhotoId} src={preview ?? undefined} parts={m.avatar ?? null} size={96} />
          {busy === 'photo' && <span class="spinner spinner-lg avatar-spinner" aria-label={t('profile.uploading')} />}
        </div>
        <div class="profile-photo-actions">
          <label class={`btn${busy ? ' is-disabled' : ''}`}>
            <Icon name="camera" size={18} /> {hasPhoto ? t('profile.changePicture') : t('profile.addPicture')}
            <input
              ref={fileInput}
              class="visually-hidden"
              type="file"
              accept="image/*"
              disabled={!!busy}
              onChange={(e) => void changePhoto(e.currentTarget.files?.[0])}
            />
          </label>
          <button type="button" class={`btn${making ? ' is-active' : ''}`} disabled={!!busy} aria-expanded={making} onClick={() => setMaking((v) => !v)}>
            <Icon name="smile" size={18} /> {m.avatar ? t('avatar.edit') : t('avatar.make')}
          </button>
          {hasPicture && !making && (
            <button type="button" class="btn btn-ghost" disabled={!!busy} onClick={() => void removePhoto()}>
              {t('profile.removePicture')}
            </button>
          )}
        </div>
      </section>
      {making && <AvatarMaker start={m.avatar} onDone={() => setMaking(false)} />}

      <form class="form detail-section" onSubmit={(e) => void saveName(e)}>
        <label class="field">
          <span>{t('profile.name')}</span>
          <div class="field-row">
            <input
              type="text"
              name="name"
              autoComplete="nickname"
              required
              minLength={2}
              maxLength={40}
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
            />
            <button type="submit" class="btn btn-primary" disabled={!!busy || name.trim() === m.name}>
              {t('profile.save')}
            </button>
          </div>
        </label>
        <div class="field">
          <span>{t('profile.email')}</span>
          <p class="field-static">{m.email}</p>
          <small class="muted">{t('profile.emailHint')}</small>
        </div>
        {error && (
          <p class="form-error" role="alert">
            {error}
          </p>
        )}
      </form>

      <section class="detail-section">
        <h2>{t('profile.language')}</h2>
        <div class="segmented" role="group" aria-label={t('profile.language')}>
          {(['de', 'en'] as Lang[]).map((l) => (
            <button type="button" key={l} class={lang.value === l ? 'active' : ''} aria-pressed={lang.value === l} onClick={() => setLanguage(l)}>
              {l === 'de' ? 'Deutsch' : 'English'}
            </button>
          ))}
        </div>
        <p class="muted small">{t('profile.languageHint')}</p>
      </section>

      <NotifySettingsSection />

      <syncChunk.With quiet render={(s) => <s.DevicesSection />} />

      {isAdmin.value && (
        <section class="detail-section">
          <a class="btn" href="#/admin">
            <Icon name="users" size={18} /> {t('profile.admin')}
          </a>
        </section>
      )}

      <section class="detail-section actions">
        <button type="button" class="btn" disabled={!!busy} onClick={() => void signOut(false)}>
          <Icon name="logout" size={18} /> {t('profile.signOut')}
        </button>
        <button type="button" class="btn btn-ghost" disabled={!!busy} onClick={() => void signOut(true)}>
          {t('profile.signOutAll')}
        </button>
      </section>
    </div>
  );
}

export function PageTop({ fallback = '#/' }: { fallback?: string }) {
  return (
    <div class="detail-top">
      <button type="button" class="icon-btn" onClick={() => back(fallback)} aria-label={t('common.back')}>
        <Icon name="back" />
      </button>
    </div>
  );
}
