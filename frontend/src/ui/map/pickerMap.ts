import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface PickerController {
  setPin(pos: { lat: number; lng: number } | null, pan?: boolean): void;
  invalidate(): void;
  destroy(): void;
}

/** Small map with one draggable pin; tapping the map moves the pin there. */
export function createPicker(
  el: HTMLElement,
  start: { lat: number; lng: number; zoom: number },
  onPick: (pos: { lat: number; lng: number }) => void,
  pinLabel: string,
): PickerController {
  const map = L.map(el, { center: [start.lat, start.lng], zoom: start.zoom, minZoom: 2, zoomControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(map);

  const div = document.createElement('div');
  div.className = 'pin-edit';
  const icon = L.divIcon({ html: div, className: 'pin-wrap', iconSize: [30, 30], iconAnchor: [15, 30] });
  let marker: L.Marker | null = null;

  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  const pick = (ll: L.LatLng) => onPick({ lat: round(ll.lat), lng: round(L.Util.wrapNum(ll.lng, [-180, 180], true)) });

  map.on('click', (e: L.LeafletMouseEvent) => pick(e.latlng));

  return {
    setPin(pos, pan) {
      if (!pos) {
        marker?.remove();
        marker = null;
        return;
      }
      if (!marker) {
        marker = L.marker([pos.lat, pos.lng], { icon, draggable: true, keyboard: true, title: pinLabel, alt: pinLabel }).addTo(map);
        marker.on('dragend', () => pick(marker!.getLatLng()));
      } else {
        marker.setLatLng([pos.lat, pos.lng]);
      }
      if (pan) map.setView([pos.lat, pos.lng], Math.max(map.getZoom(), 17), { animate: false });
    },
    invalidate() {
      map.invalidateSize();
    },
    destroy() {
      map.remove();
    },
  };
}
