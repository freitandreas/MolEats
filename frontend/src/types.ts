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
  /** Regular opening hours, as text per language. */
  hours?: LText;
  /** English Wikipedia article about the restaurant. */
  wiki?: string;
}

export interface User extends Row {
  name?: string;
  avatarPhotoId?: string;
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
  /** Saved for later: "place:<id>", newest first. */
  saved?: string[];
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
