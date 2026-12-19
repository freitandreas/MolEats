import { useEffect, useRef, useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { me, signInRequest, startSession } from '../../data/session';
import { errorCode, errorText } from '../../errors';
import { lang, t } from '../../i18n';
import type { Me } from '../../types';
import { Sheet } from '../common';
import { showNotice } from '../notice';

type Step = 'email' | 'code' | 'join' | 'requested' | 'pending' | 'blocked';

/** Remembered on this device so an installed app that was closed to read the email resumes at the code. */
const PENDING_KEY = 'moleats.signin';
const PENDING_MS = 15 * 60 * 1000;
const EMAIL_KEY = 'moleats.email';

function readPending(): string | null {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as { email?: string; at?: number } | null;
    return p?.email && p.at && Date.now() - p.at < PENDING_MS ? p.email : null;
  } catch {
    return null;
  }
}
function writePending(email: string | null) {
  try {
    if (email) localStorage.setItem(PENDING_KEY, JSON.stringify({ email, at: Date.now() }));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}
function savedEmail(): string {
  try {
    return localStorage.getItem(EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

export function signedIn(token: string, account: Me) {
  startSession(token, account);
  writePending(null);
  try {
    localStorage.setItem(EMAIL_KEY, account.email);
  } catch {
    /* ignore */
  }
  signInRequest.value = null;
  showNotice(t('signin.done', { name: account.name }));
}

export function SignInSheet() {
  const request = signInRequest.value;
  const open = request !== null && !me.value;
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const firstField = useRef<HTMLInputElement>(null);

  // Signed in meanwhile (link opened in another tab): the request is done.
  useEffect(() => {
    if (me.value && signInRequest.value) signInRequest.value = null;
  }, [me.value]);

  // Opening: resume a sign-in that is waiting for its code, else start with the email.
  useEffect(() => {
    if (!open) return;
    const pending = readPending();
    setEmail(pending ?? (email || savedEmail()));
    setStep(pending ? 'code' : 'email');
    setCode('');
    setError('');
  }, [open]);

  // Focus the step's first field (the dialog is already open: child effects run first).
  // Never steal focus from a field the user is already typing in.
  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
    firstField.current?.focus();
  }, [open, step]);

  const close = () => {
    signInRequest.value = null;
  };

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
      if (errorCode(e) === 'code_expired') setCode('');
    } finally {
      setBusy(false);
    }
  }

  const requestEmail = () =>
    run(async () => {
      const res = await callApi<{ status: string }>('auth.request', { email, lang: lang.value });
      if (res.status === 'sent') {
        writePending(email.trim().toLowerCase());
        setCode('');
        setStep('code');
      } else if (res.status === 'unknown') setStep('join');
      else if (res.status === 'pending') setStep('pending');
      else setStep('blocked');
    });

  const verifyCode = (value: string) =>
    run(async () => {
      const res = await callApi<{ token: string; me: Me }>('auth.verifyCode', { email, code: value });
      signedIn(res.token, res.me);
    });

  const join = () =>
    run(async () => {
      const res = await callApi<{ status: string }>('auth.join', { email, name, note, lang: lang.value });
      if (res.status === 'requested') setStep('requested');
      else if (res.status === 'pending') setStep('pending');
      else if (res.status === 'exists') await requestEmail();
      else setStep('blocked');
    });

  const title =
    step === 'code'
      ? t('signin.sentTitle')
      : step === 'join'
        ? t('signin.joinTitle')
        : step === 'requested'
          ? t('signin.requestedTitle')
          : step === 'pending'
            ? t('signin.pendingTitle')
            : step === 'blocked'
              ? t('signin.blockedTitle')
              : t('signin.title');
  const shownEmail = email.trim().toLowerCase();
  const errorLine = error ? (
    <p class="form-error" role="alert">
      {error}
    </p>
  ) : null;

  return (
    <Sheet open={open} onClose={close} title={title}>
      {step === 'email' && (
        <form
          class="form"
          onSubmit={(e) => {
            e.preventDefault();
            void requestEmail();
          }}
        >
          <p class="muted">{request?.reason ? t(request.reason) : t('signin.why')}</p>
          <label class="field">
            <span>{t('signin.emailLabel')}</span>
            <input
              ref={firstField}
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              spellcheck={false}
              required
              maxLength={254}
              value={email}
              onInput={(e) => setEmail(e.currentTarget.value)}
            />
            <small class="muted">{t('signin.emailHint')}</small>
          </label>
          {errorLine}
          <button type="submit" class="btn btn-primary btn-block" disabled={busy}>
            {busy ? <span class="spinner" aria-hidden="true" /> : null} {t('signin.continue')}
          </button>
        </form>
      )}

      {step === 'code' && (
        <form
          class="form"
          onSubmit={(e) => {
            e.preventDefault();
            void verifyCode(code);
          }}
        >
          <p>{t('signin.sentText', { email: shownEmail })}</p>
          <label class="field">
            <span>{t('signin.codeLabel')}</span>
            <input
              ref={firstField}
              class="code-input"
              type="text"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]*"
              maxLength={7}
              required
              value={code}
              onInput={(e) => {
                const v = e.currentTarget.value;
                setCode(v);
                if (v.replace(/\D/g, '').length === 6 && !busy) void verifyCode(v);
              }}
            />
          </label>
          {errorLine}
          <button type="submit" class="btn btn-primary btn-block" disabled={busy}>
            {busy ? <span class="spinner" aria-hidden="true" /> : null} {t('signin.verify')}
          </button>
          <p class="muted small">{t('signin.spam')}</p>
          <div class="form-links">
            <button type="button" class="link-btn" disabled={busy} onClick={() => void requestEmail()}>
              {t('signin.resend')}
            </button>
            <button
              type="button"
              class="link-btn"
              onClick={() => {
                writePending(null);
                setError('');
                setStep('email');
              }}
            >
              {t('signin.otherEmail')}
            </button>
          </div>
        </form>
      )}

      {step === 'join' && (
        <form
          class="form"
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          <p>{t('signin.joinText', { email: shownEmail })}</p>
          <label class="field">
            <span>{t('signin.nameLabel')}</span>
            <input
              ref={firstField}
              type="text"
              name="name"
              autoComplete="nickname"
              required
              minLength={2}
              maxLength={40}
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
            />
            <small class="muted">{t('signin.nameHint')}</small>
          </label>
          <label class="field">
            <span>{t('signin.noteLabel')}</span>
            <textarea
              name="note"
              rows={3}
              maxLength={300}
              placeholder={t('signin.notePlaceholder')}
              value={note}
              onInput={(e) => setNote(e.currentTarget.value)}
            />
          </label>
          {errorLine}
          <button type="submit" class="btn btn-primary btn-block" disabled={busy}>
            {busy ? <span class="spinner" aria-hidden="true" /> : null} {t('signin.joinSubmit')}
          </button>
          <div class="form-links">
            <button type="button" class="link-btn" onClick={() => setStep('email')}>
              {t('signin.otherEmail')}
            </button>
          </div>
        </form>
      )}

      {(step === 'requested' || step === 'pending' || step === 'blocked') && (
        <div class="form">
          <p>
            {step === 'requested'
              ? t('signin.requestedText')
              : step === 'pending'
                ? t('signin.pendingText', { email: shownEmail })
                : t('signin.blockedText')}
          </p>
          <button type="button" class="btn btn-block" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      )}
    </Sheet>
  );
}
