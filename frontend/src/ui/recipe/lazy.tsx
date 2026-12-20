import { lazyModule } from '../lazy';

/** Recipe list and pages with the nutrition table (own chunk, loaded when recipes are opened). */
export const recipeChunk = lazyModule(() => import('./index'));
