import { API_TIMEOUT_MS, API_URL } from '../config';

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

let tokenProvider: () => string = () => '';
let onSessionRejected: (token: string) => void = () => {};
/** The session module supplies the token and hears when the server no longer accepts it. */
export function setSessionHooks(getToken: () => string, rejected: (token: string) => void) {
  tokenProvider = getToken;
  onSessionRejected = rejected;
}

export const apiConfigured = () => API_URL !== '';

/**
 * Calls the Apps Script API.
 * - text/plain body: a "simple" CORS request, so the browser sends no preflight.
 * - credentials: 'omit': no Google cookies are sent; the session token travels in the body.
 * - Apps Script answers with a redirect to script.googleusercontent.com, which fetch follows.
 */
export async function callApi<T>(action: string, args: object = {}, timeoutMs = API_TIMEOUT_MS): Promise<T> {
  if (!apiConfigured()) throw new ApiError('not_configured', 'No API configured.');
  const token = tokenProvider();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, args, token }),
      credentials: 'omit',
      redirect: 'follow',
      cache: 'no-store',
      signal: ctrl.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new ApiError('timeout', 'The server took too long to answer.');
    throw new ApiError('network', 'No connection to the server.');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ApiError(`http_${res.status}`, `Server error (${res.status}).`);
  let body: { ok: boolean; data?: T; error?: { code: string; message: string; data?: Record<string, unknown> } };
  try {
    body = await res.json();
  } catch {
    // Apps Script returns an HTML page for problems like missing authorization.
    throw new ApiError('bad_response', 'The server sent an unexpected answer.');
  }
  if (!body.ok) {
    const code = body.error?.code ?? 'unknown';
    if (token && (code === 'unauthorized' || code === 'not_allowed')) onSessionRejected(token);
    throw new ApiError(code, body.error?.message ?? 'Request failed.', body.error?.data);
  }
  return body.data as T;
}
