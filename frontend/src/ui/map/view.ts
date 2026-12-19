/** Last map position, kept between visits (and used to search near where the member is looking). */
export interface MapViewState {
  lat: number;
  lng: number;
  zoom: number;
}

const KEY = 'moleats.mapView';
export const VIENNA_VIEW: MapViewState = { lat: 48.2, lng: 16.36, zoom: 13 };

export function loadMapView(): MapViewState | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as MapViewState | null;
    if (v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && Number.isFinite(v.zoom) && Math.abs(v.lat) <= 90) return v;
  } catch {
    /* ignore */
  }
  return null;
}

export function saveMapView(v: MapViewState) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ lat: +v.lat.toFixed(5), lng: +v.lng.toFixed(5), zoom: Math.round(v.zoom) }));
  } catch {
    /* ignore */
  }
}
