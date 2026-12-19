import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError } from '../../data/api';
import { isAdmin, me, requireSignIn } from '../../data/session';
import { dataReady, here, places } from '../../data/store';
import { newClientId, write } from '../../data/write';
import { countryName, priceSymbol } from '../../domain/geo';
import { CUISINES, TAGS } from '../../domain/labels';
import {
  applyOsmTags,
  emptyDraft,
  findExisting,
  photonToDraft,
  placeToDraft,
  type PhotonFeature,
  type PlaceDraft,
} from '../../domain/osm';
import { errorText } from '../../errors';
import { label, lang, lt, t } from '../../i18n';
import type { Place, WriteResult } from '../../types';
import { Chip } from '../common';
import { Icon } from '../icons';
import type { PickerController } from '../map/pickerMap';
import { VIENNA_VIEW, loadMapView } from '../map/view';
import { showNotice } from '../notice';
import { back, hrefPlace, replaceRoute } from '../router';
import { COUNTRY_CODES } from './countries';
import { osmTags, reverseGeocode, searchPlaces } from './osmSearch';
import { uploadPhotos } from './uploadPhotos';
import { WebsitePictureChoice, useWebsitePicture } from './websitePicture';

const MAX_CUISINES = 6;
/** OSM kinds of place that already say the cuisine. */
const KIND_CUISINE: Record<string, string> = { cafe: 'cafe', ice_cream: 'ice_cream' };

/** #/add (no id) or #/place/<id>/edit. */
export function PlaceEditorPage({ id }: { id?: string }) {
  const m = me.value;
  useEffect(() => {
    if (!m) requireSignIn(id ? 'signin.reason.edit' : 'signin.reason.add');
  }, [!m]);

  if (!m) {
    return (
      <div class="detail page">
        <PageTop title={id ? t('editor.editTitle') : t('editor.addTitle')} fallback={id ? hrefPlace(id) : '#/list'} />
        <p class="muted">{t('editor.signInFirst')}</p>
      </div>
    );
  }
  if (!id) return <AddFlow />;
  const place = places.value.find((p) => p.id === id);
  if (!place) {
    return (
      <div class="detail page">
        <PageTop title={t('editor.editTitle')} fallback="#/list" />
        <p class="muted">{dataReady.value ? t('place.notFound') : t('common.loading')}</p>
      </div>
    );
  }
  return <PlaceForm key={place.id} original={place} />;
}

export function PageTop({ title, fallback }: { title: string; fallback: string }) {
  return (
    <div class="page-top">
      <button type="button" class="icon-btn" onClick={() => back(fallback)} aria-label={t('place.back')}>
        <Icon name="back" />
      </button>
      <h1>{title}</h1>
    </div>
  );
}

/* ---------- step 1: find the restaurant on OpenStreetMap ---------- */

function AddFlow() {
  const [draft, setDraft] = useState<PlaceDraft | null>(null);
  if (draft) return <PlaceForm initial={draft} onRestart={() => setDraft(null)} />;
  return <SearchStep onPick={setDraft} />;
}

function searchNear(): { lat: number; lng: number } {
  const v = here.value ?? loadMapView() ?? VIENNA_VIEW;
  return { lat: v.lat, lng: v.lng };
}

function SearchStep({ onPick }: { onPick: (d: PlaceDraft) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PhotonFeature[]>([]);
  const [state, setState] = useState<'idle' | 'searching' | 'done' | 'error'>('idle');
  const [picking, setPicking] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 3) {
      setResults([]);
      setState('idle');
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setState('searching');
      searchPlaces(query, searchNear(), ctrl.signal).then(
        (r) => {
          setResults(r);
          setState('done');
        },
        () => {
          if (!ctrl.signal.aborted) setState('error');
        },
      );
    }, 350);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  async function pick(f: PhotonFeature) {
    const key = `${f.properties.osm_type}${f.properties.osm_id}`;
    setPicking(key);
    let d = photonToDraft(f);
    d = applyOsmTags(d, await osmTags(d.osmId));
    const kind = KIND_CUISINE[f.properties.osm_value ?? ''];
    if (kind && !d.cuisines.length) d = { ...d, cuisines: [kind] };
    setPicking(null);
    onPick(d);
  }

  const all = places.value;
  return (
    <div class="detail page editor">
      <PageTop title={t('editor.addTitle')} fallback="#/list" />
      <p class="muted">{t('editor.searchHint')}</p>
      <div class="searchbox searchbox-page">
        <Icon name="search" size={18} />
        <input
          ref={input}
          type="search"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
          placeholder={t('editor.searchPlaceholder')}
          aria-label={t('editor.searchPlaceholder')}
          enterKeyHint="search"
          autoComplete="off"
        />
      </div>
      <p class="muted small" role="status" aria-live="polite">
        {state === 'searching' ? t('editor.searching') : state === 'error' ? t('editor.searchError') : state === 'done' && !results.length ? t('editor.noResults') : ''}
      </p>
      {results.length > 0 && (
        <ul class="osm-results">
          {results.map((f) => {
            const d = photonToDraft(f);
            const key = d.osmId || `${d.lat},${d.lng}`;
            const existing = findExisting(all, d);
            const where = [d.address, [d.postcode, d.city].filter(Boolean).join(' '), countryName(d.country, lang.value)].filter(Boolean).join(', ');
            return (
              <li key={key}>
                {existing ? (
                  <a class="osm-result is-known" href={hrefPlace(existing.id)}>
                    <strong>{d.name}</strong>
                    <span class="muted small">{where}</span>
                    <span class="known-badge">{t('editor.alreadyIn')}</span>
                  </a>
                ) : (
                  <button type="button" class="osm-result" disabled={picking !== null} onClick={() => void pick(f)}>
                    <strong>{d.name}</strong>
                    <span class="muted small">{where}</span>
                    {picking === key && <span class="spinner" aria-hidden="true" />}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" class="btn" onClick={() => onPick({ ...emptyDraft(), name: q.trim().slice(0, 100) })}>
        <Icon name="edit" /> {t('editor.manual')}
      </button>
      <p class="muted small osm-credit">{t('editor.osmCredit')}</p>
    </div>
  );
}

/* ---------- step 2: the form (also used for editing) ---------- */

const FIELDS = ['name', 'cuisines', 'cuisineDetail', 'address', 'postcode', 'city', 'country', 'website', 'phone', 'tags', 'priceLevel', 'osmId'] as const;


const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const trimmed = (d: PlaceDraft): PlaceDraft => ({
  ...d,
  name: d.name.trim(),
  cuisineDetail: d.cuisineDetail.trim(),
  address: d.address.trim(),
  postcode: d.postcode.trim(),
  city: d.city.trim(),
  website: d.website.trim(),
  phone: d.phone.trim(),
  note: d.note.trim(),
});

function PlaceForm({ original, initial, onRestart }: { original?: Place; initial?: PlaceDraft; onRestart?: () => void }) {
  const start = useMemo(() => (original ? placeToDraft(original, lt(original.note)) : (initial ?? emptyDraft())), [original?.id]);
  const [d, setD] = useState<PlaceDraft>(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dupe, setDupe] = useState<{ id: string; name: string } | null>(null);
  const [suggest, setSuggest] = useState<PlaceDraft | null>(null);
  const clientId = useMemo(newClientId, []); // same id on retry: the server won't add the place twice
  const geoReq = useRef<AbortController | null>(null);
  const editing = !!original;
  const webPic = useWebsitePicture(d.website, !editing);
  const [useWebPic, setUseWebPic] = useState(true);
  const set = (patch: Partial<PlaceDraft>) => setD((cur) => ({ ...cur, ...patch }));

  const existing = useMemo(() => findExisting(places.value, d, original?.id), [d.name, d.osmId, d.lat, d.lng, places.value]);
  const shownDupe = dupe ?? (existing ? { id: existing.id, name: existing.name } : null);
  const canDelete = editing && (isAdmin.value || original!.createdBy === me.value?.id);

  /** After the pin moved: fill empty address fields, offer the rest. */
  async function onPin(pos: { lat: number; lng: number }) {
    set({ lat: pos.lat, lng: pos.lng });
    geoReq.current?.abort();
    const ctrl = new AbortController();
    geoReq.current = ctrl;
    try {
      const f = await reverseGeocode(pos.lat, pos.lng, ctrl.signal);
      if (!f || ctrl.signal.aborted) return;
      const found = photonToDraft(f, emptyDraft());
      setD((cur) => {
        const next = { ...cur };
        if (!cur.address && found.address) next.address = found.address;
        if (!cur.postcode && found.postcode) next.postcode = found.postcode;
        if (!cur.city && found.city) next.city = found.city;
        if (!cur.country && found.country) next.country = found.country;
        const differs =
          (found.address && found.address !== next.address) || (found.city && found.city !== next.city) || (found.country && found.country !== next.country);
        setSuggest(differs ? found : null);
        return next;
      });
    } catch {
      /* address lookup is only a help */
    }
  }

  function changes(): Record<string, unknown> {
    const a = trimmed(start);
    const b = trimmed(d);
    const out: Record<string, unknown> = {};
    for (const f of FIELDS) if (!same(a[f], b[f])) out[f] = b[f] ?? null;
    if (a.lat !== b.lat || a.lng !== b.lng) {
      out.lat = b.lat;
      out.lng = b.lng;
    }
    if (a.note !== b.note) out.note = b.note;
    return out;
  }

  async function submit(e: Event) {
    e.preventDefault();
    setError('');
    setDupe(null);
    const v = trimmed(d);
    if (!v.name) return setError(t('editor.needName'));
    if (v.lat == null || v.lng == null) return setError(t('editor.needPin'));
    if (shownDupe) return;
    setBusy(true);
    try {
      if (editing) {
        const diff = changes();
        if (!Object.keys(diff).length) {
          back(hrefPlace(original!.id));
          return;
        }
        await write('place.update', { id: original!.id, changes: diff, lang: lang.value });
        showNotice(t('editor.saved'));
        back(hrefPlace(original!.id));
      } else {
        const place: Record<string, unknown> = { ...v };
        for (const k of Object.keys(place)) if (place[k] === '' || place[k] === null || (Array.isArray(place[k]) && !(place[k] as unknown[]).length)) delete place[k];
        const res = await write<WriteResult>('place.create', { clientId, place, lang: lang.value });
        if (webPic.status === 'found' && webPic.pic && useWebPic) {
          void uploadPhotos([webPic.pic.blob], { targetType: 'place', targetId: res.id! }, { source: webPic.pic.source });
        }
        showNotice(t('editor.added'));
        replaceRoute(hrefPlace(res.id!));
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'duplicate' && err.data && typeof err.data.id === 'string') {
        setDupe({ id: err.data.id, name: String(err.data.name ?? '') });
      } else {
        setError(errorText(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!original || !confirm(t('editor.deleteConfirm', { name: original.name }))) return;
    setBusy(true);
    try {
      await write('place.delete', { id: original.id });
      showNotice(t('editor.deleted'));
      replaceRoute('#/list');
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const symbol = priceSymbol(d.country);
  return (
    <form class="detail page editor" onSubmit={(e) => void submit(e)} noValidate>
      <PageTop title={editing ? t('editor.editTitle') : t('editor.addTitle')} fallback={editing ? hrefPlace(original!.id) : '#/list'} />
      {onRestart && (
        <button type="button" class="link-btn" onClick={onRestart}>
          {t('editor.searchAgain')}
        </button>
      )}

      <label class="field">
        <span class="field-label">{t('field.name')} *</span>
        <input value={d.name} maxLength={100} required onInput={(e) => set({ name: e.currentTarget.value })} />
      </label>

      <WebsitePictureChoice state={webPic} use={useWebPic} onUse={setUseWebPic} />

      <fieldset class="field">
        <legend class="field-label">{t('field.location')} *</legend>
        <LocationPicker pos={d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null} onPick={(p) => void onPin(p)} />
        <p class="muted small">{d.lat == null ? t('editor.pinHintEmpty') : t('editor.pinHint')}</p>
        {suggest && (
          <p class="suggest">
            {t('editor.addressFound')}{' '}
            <strong>{[suggest.address, [suggest.postcode, suggest.city].filter(Boolean).join(' '), countryName(suggest.country, lang.value)].filter(Boolean).join(', ')}</strong>{' '}
            <button
              type="button"
              class="link-btn"
              onClick={() => {
                set({ address: suggest.address, postcode: suggest.postcode, city: suggest.city, country: suggest.country || d.country });
                setSuggest(null);
              }}
            >
              {t('editor.useAddress')}
            </button>
          </p>
        )}
      </fieldset>

      <div class="field-row">
        <label class="field grow">
          <span class="field-label">{t('field.address')}</span>
          <input value={d.address} maxLength={150} autoComplete="off" onInput={(e) => set({ address: e.currentTarget.value })} />
        </label>
      </div>
      <div class="field-row">
        <label class="field small-field">
          <span class="field-label">{t('field.postcode')}</span>
          <input value={d.postcode} maxLength={12} autoComplete="off" onInput={(e) => set({ postcode: e.currentTarget.value })} />
        </label>
        <label class="field grow">
          <span class="field-label">{t('field.city')}</span>
          <input value={d.city} maxLength={80} autoComplete="off" onInput={(e) => set({ city: e.currentTarget.value })} />
        </label>
      </div>
      <label class="field">
        <span class="field-label">{t('field.country')}</span>
        <CountrySelect value={d.country} onChange={(country) => set({ country })} />
      </label>

      <fieldset class="field">
        <legend class="field-label">
          {t('field.cuisines')} <span class="muted small">{t('editor.upTo', { n: MAX_CUISINES })}</span>
        </legend>
        <CuisinePicker value={d.cuisines} onChange={(cuisines) => set({ cuisines })} />
      </fieldset>
      <label class="field">
        <span class="field-label">{t('field.cuisineDetail')}</span>
        <input value={d.cuisineDetail} maxLength={80} placeholder={t('editor.cuisineDetailHint')} onInput={(e) => set({ cuisineDetail: e.currentTarget.value })} />
      </label>

      <fieldset class="field">
        <legend class="field-label">{t('field.priceLevel')}</legend>
        <div class="chips">
          <Chip active={d.priceLevel == null} onClick={() => set({ priceLevel: null })}>
            {t('editor.priceUnknown')}
          </Chip>
          {[1, 2, 3, 4].map((n) => (
            <Chip key={n} active={d.priceLevel === n} onClick={() => set({ priceLevel: n })}>
              {symbol.repeat(n)}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset class="field">
        <legend class="field-label">{t('field.tags')}</legend>
        <div class="chips">
          {Object.keys(TAGS).map((k) => {
            const on = d.tags.includes(k);
            return (
              <Chip key={k} active={on} onClick={() => set({ tags: on ? d.tags.filter((x) => x !== k) : [...d.tags, k] })}>
                {label(TAGS, k)}
              </Chip>
            );
          })}
        </div>
      </fieldset>

      <label class="field">
        <span class="field-label">{t('field.website')}</span>
        <input type="url" inputMode="url" value={d.website} maxLength={300} placeholder="https://" onInput={(e) => set({ website: e.currentTarget.value })} />
      </label>
      <label class="field">
        <span class="field-label">{t('field.phone')}</span>
        <input type="tel" value={d.phone} maxLength={40} onInput={(e) => set({ phone: e.currentTarget.value })} />
      </label>
      <label class="field">
        <span class="field-label">{t('field.note')}</span>
        <textarea value={d.note} maxLength={500} rows={3} placeholder={t('editor.noteHint')} onInput={(e) => set({ note: e.currentTarget.value })} />
      </label>

      {shownDupe && (
        <p class="form-error" role="alert">
          {t('editor.duplicate')} <a href={hrefPlace(shownDupe.id)}>{shownDupe.name || t('editor.openIt')}</a>
        </p>
      )}
      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}

      <div class="form-actions sticky-actions">
        {canDelete && (
          <button type="button" class="btn danger" disabled={busy} onClick={() => void remove()}>
            <Icon name="trash" /> {t('editor.delete')}
          </button>
        )}
        <span class="grow" />
        <button type="button" class="btn" onClick={() => back(editing ? hrefPlace(original!.id) : '#/list')}>
          {t('common.cancel')}
        </button>
        <button type="submit" class="btn btn-primary" disabled={busy || !!shownDupe}>
          {busy && <span class="spinner" aria-hidden="true" />} {editing ? t('common.save') : t('editor.add')}
        </button>
      </div>
      {!editing && <p class="muted small">{t('editor.addedHint')}</p>}
    </form>
  );
}

function CountrySelect({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const l = lang.value;
  const options = useMemo(
    () => COUNTRY_CODES.map((c) => ({ c, name: countryName(c, l) })).sort((a, b) => a.name.localeCompare(b.name, l)),
    [l],
  );
  return (
    <select value={value} onChange={(e) => onChange(e.currentTarget.value)}>
      <option value="">—</option>
      {value && !COUNTRY_CODES.includes(value) && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.c} value={o.c}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

function CuisinePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [filter, setFilter] = useState('');
  const [all, setAll] = useState(false);
  const l = lang.value;
  const keys = useMemo(() => Object.keys(CUISINES).sort((a, b) => label(CUISINES, a).localeCompare(label(CUISINES, b), l)), [l]);
  const f = filter.trim().toLowerCase();
  const shown = keys.filter((k) => value.includes(k) || (f ? label(CUISINES, k).toLowerCase().includes(f) : all));
  const toggle = (k: string) => {
    if (value.includes(k)) onChange(value.filter((x) => x !== k));
    else if (value.length < MAX_CUISINES) onChange([...value, k]);
    else showNotice(t('editor.upTo', { n: MAX_CUISINES }), 'error');
  };
  return (
    <div class="cuisine-picker">
      <input type="search" value={filter} placeholder={t('editor.cuisineSearch')} aria-label={t('editor.cuisineSearch')} onInput={(e) => setFilter(e.currentTarget.value)} />
      <div class="chips">
        {shown.map((k) => (
          <Chip key={k} active={value.includes(k)} onClick={() => toggle(k)}>
            {label(CUISINES, k)}
          </Chip>
        ))}
        {!f && !all && (
          <button type="button" class="link-btn" onClick={() => setAll(true)}>
            {t('editor.allCuisines')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Leaflet map with one pin (Leaflet is shared with the main map chunk). */
function LocationPicker({ pos, onPick }: { pos: { lat: number; lng: number } | null; onPick: (p: { lat: number; lng: number }) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const ctrl = useRef<PickerController | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void import('../map/pickerMap').then(({ createPicker }) => {
      if (cancelled || !el.current) return;
      const view = pos ? { ...pos, zoom: 17 } : (here.value ? { ...here.value, zoom: 16 } : (loadMapView() ?? VIENNA_VIEW));
      ctrl.current = createPicker(el.current, view, (p) => pickRef.current(p), t('field.location'));
      setReady(true);
    });
    return () => {
      cancelled = true;
      ctrl.current?.destroy();
      ctrl.current = null;
    };
  }, []);

  const lastPan = useRef<string>('');
  useEffect(() => {
    if (!ready || !ctrl.current) return;
    const k = pos ? `${pos.lat},${pos.lng}` : '';
    ctrl.current.setPin(pos, lastPan.current === '' && !!pos);
    if (pos) lastPan.current = k;
  }, [ready, pos?.lat, pos?.lng]);

  return <div ref={el} class="picker-map" aria-label={t('field.location')} />;
}

