import { signal } from '@preact/signals';
import { t } from '../../i18n';

/**
 * Sign-in, profile and admin screens live in their own chunk: most visits only browse, so the
 * startup bundle stays small. The service worker precaches the chunk, so opening it is instant later.
 */
type AccountPages = typeof import('./pages');
const pages = signal<AccountPages | null>(null);
const failed = signal(false);
let loading: Promise<void> | null = null;

export function loadAccountPages(): Promise<void> {
  loading ??= import('./pages').then(
    (m) => {
      pages.value = m;
    },
    () => {
      failed.value = true;
      loading = null;
    },
  );
  return loading;
}

/** Renders `render(pages)` once the chunk is there; a loading line until then. */
export function WithAccountPages({ render, quiet }: { render: (p: AccountPages) => preact.ComponentChildren; quiet?: boolean }) {
  const p = pages.value;
  if (p) return <>{render(p)}</>;
  void loadAccountPages();
  if (quiet) return null;
  return (
    <div class="detail page">
      <p class="muted">{failed.value ? t('error.network') : t('common.loading')}</p>
    </div>
  );
}
