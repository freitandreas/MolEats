import { signal } from '@preact/signals';

/** Short confirmation or error at the bottom of the screen ("Saved", "Signed in as …"). */
export const notice = signal<{ text: string; kind: 'ok' | 'error'; id: number } | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

export function showNotice(text: string, kind: 'ok' | 'error' = 'ok', ms = 4000) {
  clearTimeout(timer);
  const id = Date.now();
  notice.value = { text, kind, id };
  timer = setTimeout(() => {
    if (notice.value?.id === id) notice.value = null;
  }, ms);
}
