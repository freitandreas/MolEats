import { useEffect, useState } from 'preact/hooks';
import { callApi } from '../../data/api';
import { placeInfoById } from '../../data/store';
import { errorText } from '../../errors';
import { t } from '../../i18n';
import { Sheet } from '../common';
import { webPictureFor } from '../place/state';
import { uploadPhotos } from './uploadPhotos';

export interface WebPicture {
  blob: Blob;
  url: string; // object URL for the preview (revoke when done)
  source: string;
}

type Answer = { found: false; reason: string } | { found: true; image: string; mime: string; source: string };

/** The picture the restaurant's website names for link previews, fetched by the server. Null if there is none. */
export async function fetchWebsitePicture(website: string): Promise<WebPicture | null> {
  const res = await callApi<Answer>('place.previewImage', { url: website }, 45_000);
  if (!res.found) return null;
  const bin = atob(res.image);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: res.mime });
  return { blob, url: URL.createObjectURL(blob), source: res.source };
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** Looks up a picture whenever `website` settles on a plausible URL; null while none. */
export function useWebsitePicture(website: string, enabled: boolean) {
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'none' | 'found'; pic?: WebPicture }>({ status: 'idle' });
  const url = /^https?:\/\/[^\s/]+\.[^\s/]+/i.test(website.trim()) ? website.trim() : '';
  useEffect(() => {
    if (!enabled || !url) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    let made: WebPicture | null = null;
    const timer = setTimeout(() => {
      setState({ status: 'loading' });
      fetchWebsitePicture(url).then(
        (pic) => {
          made = pic;
          if (cancelled) {
            if (pic) URL.revokeObjectURL(pic.url);
            return;
          }
          setState(pic ? { status: 'found', pic } : { status: 'none' });
        },
        () => !cancelled && setState({ status: 'none' }),
      );
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (made) URL.revokeObjectURL(made.url);
    };
  }, [url, enabled]);
  return state;
}

/** Preview with a checkbox, used in the add form. */
export function WebsitePictureChoice(props: { state: ReturnType<typeof useWebsitePicture>; use: boolean; onUse: (v: boolean) => void }) {
  const { state } = props;
  if (state.status === 'idle') return null;
  return (
    <fieldset class="field web-picture">
      <legend class="field-label">{t('photos.webTitle')}</legend>
      {state.status === 'loading' && (
        <p class="muted small">
          <span class="spinner" aria-hidden="true" /> {t('photos.webLooking')}
        </p>
      )}
      {state.status === 'none' && <p class="muted small">{t('photos.webNone')}</p>}
      {state.status === 'found' && state.pic && (
        <label class="web-picture-choice">
          <img src={state.pic.url} alt="" />
          <span>
            <span class="check">
              <input type="checkbox" checked={props.use} onChange={(e) => props.onUse(e.currentTarget.checked)} /> {t('photos.webUse')}
            </span>
            <span class="muted small">{t('photos.webFrom', { host: hostOf(state.pic.source) })}</span>
          </span>
        </label>
      )}
    </fieldset>
  );
}

/** Sheet on a restaurant page: look up the website picture and add it as a photo. */
export function WebPictureSheet() {
  const target = webPictureFor.value;
  if (!target) return null;
  return <WebPictureSheetInner key={target.placeId} placeId={target.placeId} website={target.website} />;
}

function WebPictureSheetInner({ placeId, website }: { placeId: string; website: string }) {
  const [pic, setPic] = useState<WebPicture | null>(null);
  const [status, setStatus] = useState<'loading' | 'found' | 'none' | 'error'>('loading');
  const [error, setError] = useState('');
  const close = () => (webPictureFor.value = null);
  const name = placeInfoById.value.get(placeId)?.place.name ?? '';

  useEffect(() => {
    let alive = true;
    let made: WebPicture | null = null;
    fetchWebsitePicture(website).then(
      (p) => {
        made = p;
        if (!alive) return;
        setPic(p);
        setStatus(p ? 'found' : 'none');
      },
      (e) => {
        if (!alive) return;
        setError(errorText(e));
        setStatus('error');
      },
    );
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made.url);
    };
  }, []);

  return (
    <Sheet
      open
      onClose={close}
      title={t('photos.webTitle')}
      footer={
        <div class="form-actions">
          <button type="button" class="btn" onClick={close}>
            {status === 'found' ? t('common.cancel') : t('common.close')}
          </button>
          {status === 'found' && pic && (
            <button
              type="button"
              class="btn btn-primary"
              onClick={() => {
                close();
                void uploadPhotos([pic.blob], { targetType: 'place', targetId: placeId }, { source: pic.source });
              }}
            >
              {t('photos.webAdd')}
            </button>
          )}
        </div>
      }
    >
      <div class="web-picture-sheet">
        {status === 'loading' && (
          <p class="muted">
            <span class="spinner" aria-hidden="true" /> {t('photos.webLooking')}
          </p>
        )}
        {status === 'none' && <p>{t('photos.webNoneFor', { name })}</p>}
        {status === 'error' && <p class="form-error">{error}</p>}
        {status === 'found' && pic && (
          <>
            <img src={pic.url} alt="" />
            <p class="muted small">{t('photos.webFrom', { host: hostOf(pic.source) })}</p>
            <p class="muted small">{t('photos.webHint')}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}
