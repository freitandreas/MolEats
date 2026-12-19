import { t } from '../i18n';

/** 1–5 as five toggle buttons (a radio group). Tapping the chosen star again clears an optional score. */
export function StarInput(props: { value: number | null; onChange: (v: number | null) => void; label: string; optional?: boolean }) {
  return (
    <div class="star-input" role="radiogroup" aria-label={props.label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={props.value === n}
          aria-label={t('rating.stars', { n })}
          class={props.value !== null && n <= props.value ? 'on' : ''}
          onClick={() => props.onChange(props.optional && props.value === n ? null : n)}
        >
          ★
        </button>
      ))}
    </div>
  );
}
