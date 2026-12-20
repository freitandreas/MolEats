import type { Photo } from '../types';

const DRIVE_ID = /^[A-Za-z0-9_-]{10,200}$/;

/** Public URL of a photo stored in Drive; Google scales it so the longer side is at most `px`. */
export function photoUrl(photo: Photo | undefined, px: number): string | null {
  if (!photo || !DRIVE_ID.test(photo.driveFileId ?? '')) return null;
  return `https://lh3.googleusercontent.com/d/${photo.driveFileId}=s${Math.round(px)}`;
}

export function initials(name: string | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = [...parts[0]][0] ?? '';
  const last = parts.length > 1 ? ([...parts[parts.length - 1]][0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** Stable hue per user so initials avatars are told apart. */
export function hueFor(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h % 360;
}

/**
 * The picture that represents a place (list card, top of its page): the newest member photo, else the
 * first picture imported from the web (the import stores the best one first).
 */
export function coverPhoto(photos: Photo[]): Photo | undefined {
  let own: Photo | undefined;
  let web: Photo | undefined;
  for (const p of photos) {
    if (p.deleted) continue;
    if (!p.source) {
      if (!own || (p.createdAt ?? '') > (own.createdAt ?? '')) own = p;
    } else if (!web || (p.createdAt ?? '') < (web.createdAt ?? '')) {
      web = p;
    }
  }
  return own ?? web;
}
