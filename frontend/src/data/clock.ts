import { signal } from '@preact/signals';

/** The time, renewed at every full minute while the page is visible ("open now", "closes in 20 min"). */
export const minute = signal(new Date());

let timer: ReturnType<typeof setTimeout> | undefined;

function schedule() {
  clearTimeout(timer);
  if (document.hidden) return;
  timer = setTimeout(() => {
    minute.value = new Date();
    schedule();
  }, 60_000 - (Date.now() % 60_000) + 50);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) minute.value = new Date();
    schedule();
  });
  schedule();
}
