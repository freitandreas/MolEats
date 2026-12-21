/** Data shapes as they arrive from the sync (one row per sheet row; empty cells are omitted). */

export type Lang = 'de' | 'en';
/** Text a member may write in either language; plain strings come from manual sheet edits. */
export type LText = string | Partial<Record<Lang, string>>;

export const DIETS = ['vegan', 'vegetarian', 'gluten_free', 'lactose_free', 'halal'] as const;
export type Diet = (typeof DIETS)[number];

export interface Row {
  id: string;
  rev?: number;
  deleted?: boolean;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Place extends Row {
  name: string;
  cuisines?: string[];
  cuisineDetail?: string;
  address?: string;
  postcode?: string | number;
  city?: string;
  /** ISO 3166 code, e.g. "AT". */
  country?: string;
  lat?: number;
  lng?: number;
  osmId?: string;
  website?: string;
  phone?: string;
  tags?: string[];
  note?: LText;
  priceLevel?: number;
  priceSource?: 'estimate' | 'menu';
  priceUpdatedAt?: string;
  dietEstimate?: Partial<Record<Diet, number>>;
  currentMenuId?: string;
  /** Notes on the opening hours (kitchen times, holidays), as text per language. Older places: the hours themselves. */
  hours?: LText;
  /** Regular opening hours in the stored form "Tu-Su 11:30-22:00; Mo off" (domain/openingHours.ts). */
  openingHours?: string;
  /** English Wikipedia article about the restaurant. */
  wiki?: string;
}

/** A drawn profile picture: indices into the avatar maker's parts. */
export interface AvatarParts {
  char: number;
  tint: number;
  face: number;
  acc: number;
  bg: number;
}

export interface User extends Row {
  name?: string;
  avatarPhotoId?: string;
  avatar?: AvatarParts;
  role?: string;
}

/** The signed-in user's own account (only ever sent to that user). */
export interface Me {
  id: string;
  rev?: number;
  email: string;
  name: string;
  role: 'admin' | 'member';
  status: string;
  lang: Lang;
  avatarPhotoId: string;
  avatar?: AvatarParts | null;
  /** Saved for later: "place:<id>", newest first. */
  saved?: string[];
  /** Notification centre: email settings and the newest notification seen (on any device). */
  notify?: NotifySettings;
}

export interface NotifySettings {
  personal: 'hourly' | 'daily' | 'off';
  news: 'daily' | 'weekly' | 'off';
  seenAt: string;
}

export interface Photo extends Row {
  targetType: 'user' | 'place' | 'comment' | 'dish' | 'recipe' | 'concept';
  targetId?: string;
  conceptKey?: string;
  driveFileId: string;
  width?: number;
  height?: number;
  caption?: LText;
  /** Web page a picture was taken from (pictures imported from the web). */
  source?: string;
  /** Content hash (pictures imported from the web, so none is stored twice). */
  hash?: string;
}

export type Course = 'starter' | 'main' | 'side' | 'dessert' | 'drink';
export type DietFlag = 'yes' | 'no' | 'on_request' | 'unknown';

export interface MenuSource {
  url?: string;
  date?: string;
  note?: string;
}

export interface Menu extends Row {
  placeId: string;
  method?: 'photo' | 'web' | 'manual';
  sources?: MenuSource[];
  /** "2026", "2026-11" or "2026-11-02". */
  menuDate?: string;
  /** ISO 4217, e.g. "EUR". */
  currency?: string;
}

/** Ingredient or section name: original (sections only) plus German and English. */
export interface Names {
  orig?: string;
  de?: string;
  en?: string;
  /** English Wikipedia article title (ingredients). */
  wiki?: string;
}

export interface Dish extends Row {
  placeId: string;
  menuId: string;
  /** Stable across menu versions (from the original name); ratings etc. target "<placeId>.<key>". */
  key?: string;
  section?: Names;
  ingredients?: Names[];
  course?: Course;
  nameOrig?: string;
  name?: LText;
  description?: LText;
  price?: number;
  diet?: Partial<Record<Diet, DietFlag>>;
  conceptKey?: string;
  /** Picture of the dish's Wikipedia article (upload.wikimedia.org). */
  image?: string;
  /** The price on an earlier menu, when it was different (set by the server on import). */
  prevPrice?: number;
  /** That menu's month ("2026-03"). */
  prevAt?: string;
}

/* ---------- recipes ---------- */

/** Text per language; recipes typed by hand have only the writer's language. */
export type BiText = Partial<Record<Lang, string>>;
export type RecipeCourse = 'breakfast' | 'starter' | 'main' | 'side' | 'dessert' | 'snack' | 'drink' | 'basic';
export const RECIPE_COURSES: RecipeCourse[] = ['breakfast', 'starter', 'main', 'side', 'dessert', 'snack', 'drink', 'basic'];
export const UNITS = ['g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'pinch', 'piece', 'clove', 'slice', 'can', 'bunch', 'stalk', 'leaf', 'sprig', 'handful', 'pack'] as const;
export type Unit = (typeof UNITS)[number];

export interface Ingredient {
  name: LText;
  amount?: number;
  unit?: Unit;
  note?: LText;
  /** Nutrition food: "u<USDA id>" from the catalog, or a CustomFoods id. */
  food?: string;
  /** Weight for the whole recipe when the unit doesn't tell (estimate from the import). */
  grams?: number;
  /** English Wikipedia article (picture and description). */
  wiki?: string;
}

export interface IngredientGroup {
  title?: LText;
  items: Ingredient[];
}

/** The content of one recipe version. */
export interface RecipeData {
  servings: number;
  prepMin?: number;
  cookMin?: number;
  groups: IngredientGroup[];
  steps: LText[];
}

export interface Recipe extends Row {
  title: LText;
  /** Language the recipe was written in. */
  lang?: Lang;
  description?: LText;
  conceptKey?: string;
  cuisines?: string[];
  tags?: string[];
  course?: RecipeCourse;
  servings?: number;
  prepMin?: number;
  cookMin?: number;
  diet?: Partial<Record<Diet, DietFlag>>;
  /** A variation: the recipe and version it was made from. */
  parentId?: string;
  parentVersion?: number;
  version?: number;
  sourceUrl?: string;
  /** Picture of the dish concept's Wikipedia article. */
  image?: string;
}

export interface RecipeVersion extends Row {
  recipeId: string;
  version: number;
  data: RecipeData;
  changeNote?: LText;
}

/** A member's own food for the nutrition table (values per 100 g). */
export interface CustomFood extends Row {
  name: LText;
  nutrients: Record<string, number>;
  portions?: Record<string, number>;
  /** Grams per millilitre. */
  gml?: number;
  /** Diet letters: V vegan, E vegetarian, G gluten-free, L lactose-free, H halal (g/h: with a suitable product). */
  diet?: string;
}

export interface Rating extends Row {
  targetType: 'place' | 'dish' | 'recipe';
  targetId: string;
  userId: string;
  overall: number;
  details?: Record<string, number>;
  diets?: Partial<Record<Diet, number>>;
}

export interface Comment extends Row {
  targetType: string;
  targetId: string;
  parentId?: string;
  kind?: string;
  text?: string;
  /** Details of comments the app writes itself, e.g. a variation: {recipeId, version}. */
  data?: Record<string, unknown>;
  /** Local only: written on this device, not yet confirmed by the server. */
  pending?: boolean;
}

export interface HistoryEntry extends Row {
  targetType: string;
  targetId: string;
  field: string;
  oldValue?: unknown;
  newValue?: unknown;
}

/** Answer of every write: the new revision and the public rows it changed. */
export interface WriteResult {
  rev: number;
  epoch: string;
  tables: Tables;
  id?: string;
}

/** Local replica: table name (as in the sheet) → rows. */
export type Tables = Record<string, Row[]>;

export interface SyncData {
  rev: number;
  epoch: string;
  upToDate?: boolean;
  reset?: boolean;
  tables?: Tables;
  /** Only when the request carried a session token. */
  me?: Me;
  session?: 'invalid';
}
