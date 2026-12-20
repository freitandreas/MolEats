import { lazyModule } from '../lazy';

/** Device management and sync (own chunk: only signed-in members need it). */
export const syncChunk = lazyModule(() => import('./index'));
