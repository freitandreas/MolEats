import { signal } from '@preact/signals';

/** Service worker registration ("new version available") and the install prompt. */
export const needRefresh = signal(false);
export const installPrompt = signal<{ prompt: () => Promise<void> } | null>(null);
export const isStandalone = signal(
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
);
export const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let updateSW: ((reload?: boolean) => Promise<void>) | null = null;

export async function initPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt.value = e as unknown as { prompt: () => Promise<void> };
  });
  window.addEventListener('appinstalled', () => {
    installPrompt.value = null;
    isStandalone.value = true;
  });
  if (import.meta.env.DEV) return;
  const { registerSW } = await import('virtual:pwa-register');
  updateSW = registerSW({
    onNeedRefresh() {
      needRefresh.value = true;
    },
  });
}

export function applyUpdate() {
  void updateSW?.(true);
}
