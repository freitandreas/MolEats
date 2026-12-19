import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { t } from '../i18n';

/**
 * A part of the app loaded on first use (sign-in, editing…), so the startup bundle stays small.
 * The service worker precaches every chunk, so later opens are instant even offline.
 */
export function lazyModule<M>(load: () => Promise<M>) {
  const mod = signal<M | null>(null);
  const failed = signal(false);
  let loading: Promise<M> | null = null;

  function get(): Promise<M> {
    loading ??= load().then(
      (m) => {
        mod.value = m;
        failed.value = false;
        return m;
      },
      (e: unknown) => {
        failed.value = true;
        loading = null;
        throw e;
      },
    );
    return loading;
  }

  /** Renders `render(module)` once loaded; a loading line (or nothing with `quiet`) until then. */
  function With({ render, quiet }: { render: (m: M) => ComponentChildren; quiet?: boolean }) {
    const m = mod.value;
    if (m) return <>{render(m)}</>;
    void get().catch(() => {});
    if (quiet) return null;
    return (
      <div class="detail page">
        <p class="muted">{failed.value ? t('error.network') : t('common.loading')}</p>
      </div>
    );
  }

  return { get, With };
}
