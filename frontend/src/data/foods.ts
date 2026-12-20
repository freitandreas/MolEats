import { computed, signal } from '@preact/signals';
import { foodFromCustom, foodsFromCatalog, type CatalogFile, type Food } from '../domain/nutrition';
import { customFoods } from './store';

/**
 * The nutrition catalog (static file from GitHub Pages, ~100 KB compressed), loaded when a recipe needs
 * it and kept by the service worker for offline use. Members' own foods come with the normal sync.
 */
export const catalog = signal<Food[] | null>(null);
export const catalogFailed = signal(false);
export const catalogSource = signal('');
let loading: Promise<Food[]> | null = null;

export function loadCatalog(): Promise<Food[]> {
  loading ??= fetch(`${import.meta.env.BASE_URL}nutrition/foods.json`, { credentials: 'omit' })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<CatalogFile>;
    })
    .then((file) => {
      const foods = foodsFromCatalog(file);
      catalog.value = foods;
      catalogSource.value = file.source;
      catalogFailed.value = false;
      return foods;
    })
    .catch((e: unknown) => {
      loading = null;
      catalogFailed.value = true;
      throw e;
    });
  return loading;
}

/** Members' foods first, then the catalog. */
export const allFoods = computed<Food[]>(() => [
  ...customFoods.value.filter((f) => !f.deleted && f.nutrients).map(foodFromCustom),
  ...(catalog.value ?? []),
]);
export const foodById = computed(() => new Map(allFoods.value.map((f) => [f.id, f])));
