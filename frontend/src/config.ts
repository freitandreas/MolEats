/** Apps Script web app URL (public; set in frontend/.env). Empty = run from the bundled snapshot only. */
export const API_URL: string = (import.meta.env.VITE_API_URL ?? '').trim();
export const BASE_URL: string = import.meta.env.BASE_URL;

/** Re-sync when the app comes back to the foreground after this long. */
export const RESYNC_AFTER_MS = 60_000;
export const API_TIMEOUT_MS = 30_000;
