import { lazyModule } from '../lazy';

/** Grocery prices: overview, receipt import, product history, shopping-list hints (own chunk). */
export const pricesChunk = lazyModule(() => import('./index'));
