import { signal } from '@preact/signals';

/** Whether the tour was offered, taken or declined; the offer comes once. */
const KEY = 'moleats.tour';

function decided(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return true; // no storage: don't offer on every visit
  }
}

function remember(v: 'taken' | 'declined') {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* offered again next time */
  }
}

/** The tour is running (ui/tour/Tour.tsx, own chunk). */
export const tourOpen = signal(false);
/** The first-visit offer is waiting. */
export const tourOffer = signal(!decided());

export function startTour() {
  tourOffer.value = false;
  remember('taken');
  tourOpen.value = true;
}

export function declineTour() {
  tourOffer.value = false;
  remember('declined');
}
