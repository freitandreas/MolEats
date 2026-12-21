import { userById } from '../../data/store';
import { countryName } from '../../domain/geo';
import { CUISINES, DIET_LABELS, TAGS } from '../../domain/labels';
import { hoursText, parseHours } from '../../domain/openingHours';
import { formatDate, label, lang, lt, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import type { HistoryEntry, LText } from '../../types';
import { hoursWords } from '../openingHours';
import { priceText } from '../PlaceCard';

export const PLACE_FIELD_KEYS = [
  'name',
  'cuisines',
  'cuisineDetail',
  'address',
  'postcode',
  'city',
  'country',
  'location',
  'website',
  'phone',
  'tags',
  'priceLevel',
  'note',
  'hours',
  'openingHours',
  'wiki',
  'dietEstimate',
  'osmId',
] as const;

export const fieldLabel = (field: string) =>
  field === 'menu' ? t('place.menu') : (PLACE_FIELD_KEYS as readonly string[]).includes(field) ? t(`field.${field}` as MessageKey) : field;

export function valueText(field: string, value: unknown, country: string): string {
  if (value === null || value === undefined || value === '') return '—';
  switch (field) {
    case 'cuisines':
      return Array.isArray(value) ? value.map((k) => label(CUISINES, String(k))).join(', ') : String(value);
    case 'tags':
      return Array.isArray(value) ? value.map((k) => label(TAGS, String(k))).join(', ') : String(value);
    case 'priceLevel':
      return priceText(Number(value), country);
    case 'country':
      return countryName(String(value), lang.value);
    case 'note':
    case 'hours':
      return lt(value as LText) || '—';
    case 'openingHours': {
      const week = parseHours(String(value));
      return week ? hoursText(week, hoursWords()) : String(value);
    }
    case 'dietEstimate':
      return typeof value === 'object'
        ? Object.entries(value as Record<string, number>).map(([k, n]) => `${label(DIET_LABELS, k)} ${n}/5`).join(', ')
        : String(value);
    default:
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
}

interface Edit {
  key: string;
  by?: string;
  at?: string;
  entries: HistoryEntry[];
}

/** Changes made in one save are shown together. */
function groupEdits(entries: HistoryEntry[]): Edit[] {
  const edits = new Map<string, Edit>();
  for (const e of entries) {
    const key = `${e.createdBy ?? ''}|${e.createdAt ?? ''}`;
    const edit = edits.get(key) ?? edits.set(key, { key, by: e.createdBy, at: e.createdAt, entries: [] }).get(key)!;
    edit.entries.push(e);
  }
  return [...edits.values()].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
}

/** Who changed what, newest first; collapsed by default. */
export function HistoryList({ entries, country }: { entries: HistoryEntry[]; country: string }) {
  if (!entries.length) return null;
  const edits = groupEdits(entries);
  return (
    <details class="history">
      <summary>{tn('history.count', edits.length)}</summary>
      <ol class="history-list">
        {edits.map((edit) => (
          <li key={edit.key}>
            <div class="history-head">
              <strong>{(edit.by && userById.value.get(edit.by)?.name) || t('common.formerMember')}</strong>
              <span class="muted small">{formatDate(edit.at)}</span>
            </div>
            <ul class="history-changes">
              {edit.entries.map((e) => (
                <li key={e.id}>
                  <span class="history-field">{fieldLabel(e.field)}</span>{' '}
                  {e.field === 'location' ? (
                    <span class="muted">{t('history.moved')}</span>
                  ) : e.field === 'deleted' ? (
                    <span class="muted">{t('history.deleted')}</span>
                  ) : e.field === 'menu' ? (
                    <span>{tn('history.menu', Number((e.newValue as { dishes?: number } | null)?.dishes) || 0)}</span>
                  ) : (
                    <span>
                      <del>{valueText(e.field, e.oldValue, country)}</del> → <ins>{valueText(e.field, e.newValue, country)}</ins>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </details>
  );
}
