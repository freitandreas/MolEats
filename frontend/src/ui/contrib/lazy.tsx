import { lazyModule } from '../lazy';

/** Adding/editing restaurants, the rating form and photo processing (own chunk, members only). */
export const contrib = lazyModule(() => import('./index'));
