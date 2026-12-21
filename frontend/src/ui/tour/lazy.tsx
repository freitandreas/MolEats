import { lazyModule } from '../lazy';

/** The app tour (own chunk: most visits never open it). */
export const tourChunk = lazyModule(() => import('./Tour'));
