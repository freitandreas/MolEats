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
}

export interface Photo extends Row {
  targetType: 'user' | 'place' | 'dish' | 'recipe' | 'concept';
  targetId?: string;
  conceptKey?: string;
  driveFileId: string;
  width?: number;
  height?: number;
  caption?: LText;
}

export type Course = 'starter' | 'main' | 'side' | 'dessert' | 'drink';
export type DietFlag = 'yes' | 'no' | 'on_request' | 'unknown';

export interface Menu extends Row {
  placeId: string;
  method?: 'photo' | 'web' | 'manual';
  sources?: string[];
  menuDate?: string;
  currency?: string;
}

export interface Dish extends Row {
  placeId: string;
  menuId: string;
  course?: Course;
  nameOrig?: string;
  name?: LText;
  description?: LText;
  price?: number;
  diet?: Partial<Record<Diet, DietFlag>>;
  conceptKey?: string;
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
