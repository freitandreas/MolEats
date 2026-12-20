import { computed, effect, signal } from '@preact/signals';
import { dishScores } from '../domain/dishes';
import { buildPlaceInfos } from '../domain/places';
import { emptyFilters, type Filters, type SortMode } from '../domain/filters';
import { buildRecipeInfos } from '../domain/recipes';
import type { Comment, CustomFood, Diet, Dish, HistoryEntry, Menu, Photo, Place, Rating, Recipe, RecipeVersion, Row, User } from '../types';
import { emptyReplica, type Replica } from './replica';

/* ---------- data ---------- */

export const replica = signal<Replica>(emptyReplica());
/** True once local data (or the first-visit snapshot) is on screen. */
export const dataReady = signal(false);

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';
export const syncState = signal<SyncState>('idle');
export const syncError = signal('');
export const lastSyncAt = signal<number | null>(null);

const table = <T extends Row>(name: string) => computed(() => (replica.value.tables[name] ?? []) as T[]);
export const places = table<Place>('Places');
export const users = table<User>('Users');
export const menus = table<Menu>('Menus');
export const dishes = table<Dish>('Dishes');
export const ratings = table<Rating>('Ratings');
export const photos = table<Photo>('Photos');
export const comments = table<Comment>('Comments');
export const history = table<HistoryEntry>('History');
export const recipes = table<Recipe>('Recipes');
export const recipeVersions = table<RecipeVersion>('RecipeVersions');
export const customFoods = table<CustomFood>('CustomFoods');

/** Rows grouped by "<targetType>:<targetId>". */
function byTarget<T extends Row & { targetType: string; targetId?: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const key = `${r.targetType}:${r.targetId ?? ''}`;
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  return map;
}
export const commentsByTarget = computed(() => byTarget(comments.value));
export const photosByTarget = computed(() => byTarget(photos.value));
export const historyByTarget = computed(() => byTarget(history.value));
export const ratingsByTarget = computed(() => byTarget(ratings.value));

export const userById = computed(() => new Map(users.value.map((u) => [u.id, u])));
export const photoById = computed(() => new Map(photos.value.map((p) => [p.id, p])));

export const placeInfos = computed(() =>
  buildPlaceInfos({ places: places.value, menus: menus.value, dishes: dishes.value, ratings: ratings.value }),
);
export const placeInfoById = computed(() => new Map(placeInfos.value.map((i) => [i.place.id, i])));
export const recipeInfos = computed(() => buildRecipeInfos({ recipes: recipes.value, versions: recipeVersions.value, ratings: ratings.value }));
export const recipeInfoById = computed(() => new Map(recipeInfos.value.map((i) => [i.recipe.id, i])));
/** Members' foods by id (live ones). */
export const customFoodById = computed(() => new Map(customFoods.value.filter((f) => !f.deleted).map((f) => [f.id, f])));
/** Member ratings per dish, by "<placeId>.<key>". */
export const dishScoreByRef = computed(() => dishScores(ratings.value));

/* ---------- UI state (persisted) ---------- */

function persisted<T>(key: string, initial: T, valid: (v: unknown) => boolean = () => true) {
  let start = initial;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (valid(parsed)) start = parsed;
    }
  } catch {
    /* ignore */
  }
  const s = signal<T>(start);
  effect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(s.value));
    } catch {
      /* ignore */
    }
  });
  return s;
}

const isFilters = (v: unknown) => !!v && typeof v === 'object' && Array.isArray((v as Filters).cuisines);
export const filters = persisted<Filters>('moleats.filters', emptyFilters(), isFilters);
filters.value = { ...emptyFilters(), ...filters.value }; // filters saved by an older version lack newer fields
export const sortMode = persisted<SortMode>('moleats.sort', 'rating', (v) => v === 'rating' || v === 'name');
export type Lens = 'rating' | Diet;
export const lens = persisted<Lens>('moleats.lens', 'rating', (v) => typeof v === 'string');
export const search = signal('');
export const here = signal<{ lat: number; lng: number } | null>(null);
/** Place highlighted on the map (mobile shows a preview card). */
export const selectedId = signal<string | null>(null);
