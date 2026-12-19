import { signal } from '@preact/signals';

/** The item whose rating form is open (rendered by App from the contrib chunk). */
export const ratingTarget = signal<{ targetType: 'place'; targetId: string } | null>(null);

/** Photo uploads in progress, for placeholders and the progress line. */
export const uploading = signal<{ targetKey: string; done: number; total: number } | null>(null);

/** The place whose website picture is being looked up (sheet rendered by App from the contrib chunk). */
export const webPictureFor = signal<{ placeId: string; website: string } | null>(null);

/** Asks the comment box of the open page to take focus (after tapping "Comment"). */
export const focusComposer = signal(0);
