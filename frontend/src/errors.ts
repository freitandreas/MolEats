import { ApiError } from './data/api';
import { hasMessage, t } from './i18n';
import type { MessageKey } from './i18n/en';

/** A message for the user in the current language, from an API error code. */
export function errorText(e: unknown): string {
  if (!(e instanceof ApiError)) return t('error.generic');
  const left = e.data?.attemptsLeft;
  if (e.code === 'code_wrong' && typeof left === 'number') return t('error.code_wrongLeft', { n: left });
  const key = `error.${e.code}` as MessageKey;
  if (hasMessage(key)) return t(key);
  if (e.code.startsWith('http_') || e.code === 'bad_response' || e.code === 'server_error') return t('error.server');
  return t('error.generic');
}

export const errorCode = (e: unknown) => (e instanceof ApiError ? e.code : 'generic');
