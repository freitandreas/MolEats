import { lazyModule } from '../lazy';

/** Sign-in, profile and admin screens (own chunk: most visits only browse). */
export const accountPages = lazyModule(() => import('./pages'));
