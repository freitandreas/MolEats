/**
 * The notification centre, worked out from the data every device already has: what happened on the
 * member's contributions (comments, replies, ratings, variations) and what is new in the group
 * (restaurants, recipes, menus). Nothing is stored per notification; the server keeps only the
 * member's "seen up to" time and email settings (Users.notify). The emails apply the same rules
 * (backend/Notify.js notesFor_). Pure: tested in notifications.test.ts.
 */
import type { Comment, Menu, Place, Rating, Recipe, Row } from '../types';

export type NoteKind = 'comment' | 'reply' | 'variation' | 'rating' | 'place' | 'recipe' | 'menu';

export interface Note {
  /** Stable: kind and row id. */
  id: string;
  kind: NoteKind;
  /** About the member's own contributions (else news of the group). */
  personal: boolean;
  /** When it happened (ISO). */
  at: string;
  actorId?: string;
  /** What it is about; a dish is "<placeId>.<key>". */
  targetType: 'place' | 'recipe' | 'dish';
  targetId: string;
  /** A comment's text. */
  text?: string;
  /** A rating's stars. */
  stars?: number;
  /** The new recipe of a variation. */
  recipeId?: string;
}

export interface NoteData {
  places: Place[];
  recipes: Recipe[];
  menus: Menu[];
  comments: Comment[];
  ratings: Rating[];
}

export const PERSONAL: NoteKind[] = ['comment', 'reply', 'variation', 'rating'];

/** Everything for `userId` that happened after `since` (ISO), newest first. */
export function notesFor(userId: string, d: NoteData, since: string, max = 100): Note[] {
  // only what a member did: rows from setup or imports have no author
  const fresh = <T extends Row>(rows: T[]) => rows.filter((r) => !r.deleted && !!r.createdBy && (r.createdAt ?? '') > since);
  const placeBy = new Map(d.places.filter((p) => !p.deleted).map((p) => [p.id, p.createdBy]));
  const recipeBy = new Map(d.recipes.filter((r) => !r.deleted).map((r) => [r.id, r.createdBy]));
  const mine = (type: string, id: string) =>
    type === 'place' ? placeBy.get(id) === userId : type === 'recipe' ? recipeBy.get(id) === userId : type === 'dish' ? placeBy.get(id.split('.')[0]) === userId : false;
  // threads the member wrote in: thread → their first comment there
  const joined = new Map<string, string>();
  for (const c of d.comments) {
    if (c.deleted || c.createdBy !== userId || c.kind === 'variation') continue;
    const thread = c.parentId || c.id;
    const at = c.createdAt ?? '';
    if (!joined.has(thread) || at < joined.get(thread)!) joined.set(thread, at);
  }

  const out: Note[] = [];
  const target = (type: string) => (type === 'recipe' || type === 'dish' ? type : 'place') as Note['targetType'];
  for (const c of fresh(d.comments)) {
    if (c.createdBy === userId || c.pending) continue;
    const base = { at: c.createdAt!, actorId: c.createdBy, targetType: target(c.targetType), targetId: c.targetId, text: c.text };
    const thread = c.parentId;
    if (thread && joined.has(thread) && joined.get(thread)! < c.createdAt!) out.push({ ...base, id: `reply:${c.id}`, kind: 'reply', personal: true });
    else if (mine(c.targetType, c.targetId)) {
      const variation = c.kind === 'variation';
      const recipeId = variation && typeof c.data?.recipeId === 'string' ? c.data.recipeId : undefined;
      out.push({ ...base, id: `${variation ? 'variation' : 'comment'}:${c.id}`, kind: variation ? 'variation' : 'comment', personal: true, recipeId });
    }
  }
  for (const r of d.ratings.filter((x) => !x.deleted && !!x.userId && (x.createdAt ?? '') > since)) {
    if (r.userId === userId || !mine(r.targetType, r.targetId)) continue;
    out.push({ id: `rating:${r.id}`, kind: 'rating', personal: true, at: r.createdAt!, actorId: r.userId, targetType: target(r.targetType), targetId: r.targetId, stars: r.overall });
  }
  for (const p of fresh(d.places)) {
    if (p.createdBy !== userId) out.push({ id: `place:${p.id}`, kind: 'place', personal: false, at: p.createdAt!, actorId: p.createdBy, targetType: 'place', targetId: p.id });
  }
  for (const r of fresh(d.recipes)) {
    if (r.createdBy === userId || (r.parentId && recipeBy.get(r.parentId) === userId)) continue; // a variation of theirs is personal
    out.push({ id: `recipe:${r.id}`, kind: 'recipe', personal: false, at: r.createdAt!, actorId: r.createdBy, targetType: 'recipe', targetId: r.id });
  }
  for (const m of fresh(d.menus)) {
    if (m.createdBy !== userId) out.push({ id: `menu:${m.id}`, kind: 'menu', personal: false, at: m.createdAt!, actorId: m.createdBy, targetType: 'place', targetId: m.placeId });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1)).slice(0, max);
}

/** Unread: newer than the member's "seen up to" time. */
export const unread = (notes: Note[], seenAt: string) => notes.filter((n) => n.at > seenAt);
