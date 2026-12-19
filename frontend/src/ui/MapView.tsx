import { useEffect, useRef, useState } from 'preact/hooks';
import { here, lens, placeInfoById, selectedId } from '../data/store';
import { DIET_LABELS } from '../domain/labels';
import { formatNumber, label, t } from '../i18n';
import { DIETS, type Diet } from '../types';
import { scoreClass } from './common';
import { locateMe, visibleInfos } from './explore';
import { Icon } from './icons';
import type { MapController, MapPoint } from './map/leafletMap';
import { PlaceCard } from './PlaceCard';
import { go, hrefPlace, isDesktop, route } from './router';

/** The map module (Leaflet) is loaded on demand, so the list and detail pages start faster. */
export function MapView() {
  const el = useRef<HTMLDivElement>(null);
  const ctrl = useRef<MapController | null>(null);
  const [ready, setReady] = useState(false);
  const [locError, setLocError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void import('./map/leafletMap').then(({ createMap }) => {
      if (cancelled || !el.current) return;
      ctrl.current = createMap(el.current, (id) => {
        if (isDesktop.value) go(hrefPlace(id));
        else selectedId.value = id;
      });
      setReady(true);
    });
    return () => {
      cancelled = true;
      ctrl.current?.destroy();
      ctrl.current = null;
    };
  }, []);

  // Markers follow search, filters and the colour lens.
  const infos = visibleInfos.value;
  const currentLens = lens.value;
  useEffect(() => {
    if (!ready || !ctrl.current) return;
    const points: MapPoint[] = [];
    for (const info of infos) {
      const p = info.place;
      if (typeof p.lat !== 'number' || typeof p.lng !== 'number') continue;
      const score = currentLens === 'rating' ? info.rating.overall : info.diets[currentLens as Diet].combined;
      points.push({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, tone: scoreClass(score), label: score === null ? '' : formatNumber(score) });
    }
    ctrl.current.setPoints(points);
  }, [ready, infos, currentLens]);

  const sel = selectedId.value;
  useEffect(() => {
    ctrl.current?.setSelected(sel);
  }, [ready, sel]);

  // Opening a place (or "show on map") centres it.
  const r = route.value;
  useEffect(() => {
    if (!ready || !sel) return;
    const info = placeInfoById.value.get(sel);
    if (info?.place.lat != null && info.place.lng != null && (r.name === 'place' || r.name === 'map')) {
      ctrl.current?.focus(info.place.lat, info.place.lng, 17);
    }
  }, [ready, sel, r.name]);

  const pos = here.value;
  useEffect(() => {
    if (ready) ctrl.current?.showHere(pos);
  }, [ready, pos]);

  const preview = !isDesktop.value && r.name === 'map' && sel ? placeInfoById.value.get(sel) : undefined;

  return (
    <div class="mapwrap">
      <div ref={el} class="map" role="region" aria-label={t('view.map')} />
      <div class="map-controls">
        <label class="select select-floating">
          <span class="select-label">{t('lens.label')}</span>
          <select value={currentLens} onChange={(e) => (lens.value = e.currentTarget.value as typeof currentLens)}>
            <option value="rating">{t('lens.rating')}</option>
            {DIETS.map((d) => (
              <option value={d} key={d}>
                {label(DIET_LABELS, d)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          class="icon-btn floating"
          aria-label={t('nearMe')}
          title={t('nearMe')}
          onClick={() => {
            setLocError('');
            void locateMe(() => setLocError(t('nearMe.unavailable')));
          }}
        >
          <Icon name="locate" />
        </button>
      </div>
      {locError && (
        <p class="notice notice-floating" role="status">
          {locError}
        </p>
      )}
      {preview && (
        <div class="preview">
          <button type="button" class="icon-btn preview-close" aria-label={t('common.close')} onClick={() => (selectedId.value = null)}>
            <Icon name="close" size={18} />
          </button>
          <PlaceCard info={preview} onOpen={() => go(hrefPlace(preview.place.id))} />
        </div>
      )}
    </div>
  );
}
