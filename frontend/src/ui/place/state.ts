import { signal } from '@preact/signals';

/** The item whose rating form is open (rendered by App from the contrib chunk). */
export const ratingTarget = signal<{ targetType: 'place' | 'recipe'; targetId: string } | null>(null);

/** Photo uploads in progress, for placeholders and the progress line. */
export const uploading = signal<{ targetKey: string; done: number; total: number } | null>(null);

/** Places whose pictures are being looked up on the web right now (place.importPictures). */
export const pictureJobs = signal<ReadonlySet<string>>(new Set());

/** Asks the comment box of the open page to take focus (after tapping "Comment"). */
export const focusComposer = signal(0);
