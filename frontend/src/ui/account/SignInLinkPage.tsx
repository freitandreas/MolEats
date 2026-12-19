import { useEffect, useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { me, requireSignIn } from '../../data/session';
import { errorCode, errorText } from '../../errors';
import { t } from '../../i18n';
import type { Me } from '../../types';
import { go, replaceRoute } from '../router';
import { signedIn } from './SignInSheet';

/** Opened from the link in a sign-in or welcome email (#/signin/<token>). */
export function SignInLinkPage({ token }: { token: string }) {
  const [error, setError] = useState<{ code: string; text: string } | null>(
    token ? null : { code: 'link_invalid', text: t('error.link_invalid') },
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    callApi<{ token: string; me: Me }>('auth.verifyLink', { token })
      .then((res) => {
        if (cancelled) return;
        signedIn(res.token, res.me);
        replaceRoute('#/');
      })
      .catch((e) => {
        if (!cancelled) setError({ code: errorCode(e), text: errorText(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // A used link while this device is already signed in (e.g. opened twice): nothing to fix.
  if (error && me.value) {
    return (
      <div class="detail page">
        <h1>{t('signin.done', { name: me.value.name })}</h1>
        <button type="button" class="btn btn-primary" onClick={() => go('#/')}>
          {t('view.map')}
        </button>
      </div>
    );
  }
  if (!error) {
    return (
      <div class="detail page page-center" aria-busy="true">
        <span class="spinner spinner-lg" aria-hidden="true" />
        <p>{t('signin.linkWorking')}</p>
      </div>
    );
  }
  return (
    <div class="detail page">
      <h1>{t('signin.linkFailed')}</h1>
      <p>{error.text}</p>
      {error.code === 'link_used' && <p class="muted">{t('signin.linkUsedHint')}</p>}
      <div class="actions">
        <button type="button" class="btn btn-primary" onClick={() => requireSignIn()}>
          {t('signin.requestNew')}
        </button>
        <button type="button" class="btn" onClick={() => go('#/')}>
          {t('view.map')}
        </button>
      </div>
    </div>
  );
}
