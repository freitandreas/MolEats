import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Supercluster from 'supercluster';
import { VIENNA_VIEW, loadMapView, saveMapView } from './view';

export interface MapPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** Text inside the marker (score), may be empty. */
  label: string;
  /** CSS class for the colour (s0–s5). */
  tone: string;
}

export interface MapController {
  setPoints(points: MapPoint[]): void;
  setSelected(id: string | null): void;
  focus(lat: number, lng: number, zoom?: number): void;
  /** Shows all these positions. */
  fit(positions: { lat: number; lng: number }[]): void;
  showHere(pos: { lat: number; lng: number } | null): void;
  destroy(): void;
}


/** Imperative Leaflet map with client-side clustering. All text goes in via textContent (never as HTML). */
export function createMap(el: HTMLElement, onSelect: (id: string) => void): MapController {
  const saved = loadMapView();
  const start = saved ?? VIENNA_VIEW;
  const map = L.map(el, { zoomControl: false, center: [start.lat, start.lng], zoom: start.zoom, minZoom: 2, worldCopyJump: true });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(map);

  const layer = L.layerGroup().addTo(map);
  let hereMarker: L.CircleMarker | null = null;
  let index = new Supercluster<{ i: number }>({ radius: 44, maxZoom: 16 });
  let points: MapPoint[] = [];
  let selected: string | null = null;
  let fitted = saved !== null; // a returning visitor sees the map where they left it

  function markerIcon(p: MapPoint): L.DivIcon {
    const div = document.createElement('div');
    div.className = `pin ${p.tone}${p.id === selected ? ' selected' : ''}`;
    const span = document.createElement('span');
    span.textContent = p.label;
    div.appendChild(span);
    return L.divIcon({ html: div, className: 'pin-wrap', iconSize: [34, 34], iconAnchor: [17, 17] });
  }

  function clusterIcon(count: number): L.DivIcon {
    const div = document.createElement('div');
    div.className = 'cluster';
    div.textContent = String(count);
    return L.divIcon({ html: div, className: 'pin-wrap', iconSize: [40, 40], iconAnchor: [20, 20] });
  }

  function render() {
    layer.clearLayers();
    if (!points.length) return;
    const b = map.getBounds();
    const zoom = Math.round(map.getZoom());
    for (const c of index.getClusters([b.getWest() - 0.01, b.getSouth() - 0.01, b.getEast() + 0.01, b.getNorth() + 0.01], zoom)) {
      const [lng, lat] = c.geometry.coordinates;
      const props = c.properties as { cluster?: boolean; cluster_id?: number; point_count?: number; i?: number };
      if (props.cluster) {
        const m = L.marker([lat, lng], { icon: clusterIcon(props.point_count ?? 0), keyboard: true });
        m.on('click', () => map.flyTo([lat, lng], Math.min(index.getClusterExpansionZoom(props.cluster_id!), 18), { duration: 0.4 }));
        layer.addLayer(m);
      } else {
        const p = points[props.i!];
        const m = L.marker([lat, lng], {
          icon: markerIcon(p),
          title: p.name,
          alt: p.name,
          keyboard: true,
          zIndexOffset: p.id === selected ? 1000 : 0,
        });
        const tip = document.createElement('span');
        tip.textContent = p.name;
        m.bindTooltip(tip, { direction: 'top', offset: [0, -16] });
        m.on('click', () => onSelect(p.id));
        layer.addLayer(m);
      }
    }
  }

  map.on('moveend', () => {
    render();
    const c = map.getCenter();
    saveMapView({ lat: c.lat, lng: L.Util.wrapNum(c.lng, [-180, 180], true), zoom: map.getZoom() });
  });

  return {
    setPoints(next) {
      points = next;
      index = new Supercluster<{ i: number }>({ radius: 44, maxZoom: 16 });
      index.load(
        next.map((p, i) => ({ type: 'Feature' as const, properties: { i }, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] } })),
      );
      if (!fitted && next.length) {
        fitted = true;
        map.fitBounds(L.latLngBounds(next.map((p) => [p.lat, p.lng] as L.LatLngTuple)), { padding: [40, 40], maxZoom: 15 });
      }
      render();
    },
    setSelected(id) {
      if (id === selected) return;
      selected = id;
      render();
    },
    focus(lat, lng, zoom) {
      map.flyTo([lat, lng], Math.max(map.getZoom(), zoom ?? 16), { duration: 0.5 });
    },
    fit(positions) {
      if (!positions.length) return;
      map.fitBounds(L.latLngBounds(positions.map((p) => [p.lat, p.lng] as L.LatLngTuple)), { padding: [40, 40], maxZoom: 15 });
    },
    showHere(pos) {
      hereMarker?.remove();
      hereMarker = null;
      if (!pos) return;
      hereMarker = L.circleMarker([pos.lat, pos.lng], { radius: 8, className: 'here-dot' }).addTo(map);
      map.flyTo([pos.lat, pos.lng], Math.max(map.getZoom(), 15), { duration: 0.5 });
    },
    destroy() {
      map.remove();
    },
  };
}
