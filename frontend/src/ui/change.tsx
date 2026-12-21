import { locale, t } from '../i18n';

/** "+8 %", "−0.5 %": a change as a signed percentage. */
export function pctText(change: number): string {
  return new Intl.NumberFormat(locale(), { style: 'percent', signDisplay: 'always', maximumFractionDigits: Math.abs(change) < 0.1 ? 1 : 0 }).format(change);
}

/** Price went up (↑, warm) or down (↓, blue): arrow and text, never colour alone. */
export function ChangeBadge({ change, title }: { change: number; title?: string }) {
  const up = change > 0;
  return (
    <span class={`change-badge ${up ? 'is-up' : 'is-down'}`} title={title ?? t(up ? 'prices.dearer' : 'prices.cheaper')}>
      <span aria-hidden="true">{up ? '↑' : '↓'}</span> {pctText(change)}
    </span>
  );
}
