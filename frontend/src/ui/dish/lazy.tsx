import { lazyModule } from '../lazy';

/** The dish page with its Wikipedia lookups (own chunk, loaded when a dish is opened). */
export const dishChunk = lazyModule(() => import('./DishSheet'));
