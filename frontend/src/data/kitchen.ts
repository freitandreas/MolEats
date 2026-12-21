import { signal } from '@preact/signals';
import {
  cleanKitchen,
  emptyKitchen,
  KITCHEN_PARTS,
  itemKey,
  mergeKitchen,
  purgeTombstones,
  type KitchenData,
  type MealSlot,
  type PantryItem,
  type PlanEntry,
  type Receipt,
  type ShopItem,
} from '../domain/kitchen';
import type { Unit } from '../types';

/**
 * Pantry, week plan and shopping list: on this device only (localStorage), never in the shared sheet.
 * Other open tabs follow through the storage event; other devices through the encrypted device sync.
 */
const KEY = 'moleats.kitchen';
const SETTINGS_KEY = 'moleats.kitchenSettings';

function load(): KitchenData {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return raw?.v === 1 ? purgeTombstones(cleanKitchen(raw.data), Date.now()) : emptyKitchen();
  } catch {
    return emptyKitchen();
  }
}

export const kitchen = signal<KitchenData>(load());

function save(d: KitchenData) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, data: d }));
  } catch {
    /* storage full or blocked: keep it in memory */
  }
}

window.addEventListener('storage', (e) => {
  if (e.key === KEY) kitchen.value = load();
});

function set(next: KitchenData) {
  if (next === kitchen.value) return;
  kitchen.value = next;
  save(next);
}

/** Another device's state, merged in (newest entry wins). True if something changed here. */
export function mergeRemote(remote: KitchenData): boolean {
  const before = kitchen.value;
  const next = mergeKitchen(before, remote);
  set(next);
  return next !== before;
}

/** Time stamp for a change: now, but always after the entry's last change (other devices' clocks may be ahead). */
const stampAfter = (prev?: { at: number }) => Math.max(Date.now(), (prev?.at ?? 0) + 1);
const newId = (prefix: string) => prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 12);

function patch<P extends (typeof KITCHEN_PARTS)[number]>(part: P, items: KitchenData[P][string][]) {
  if (!items.length) return;
  const cur = kitchen.value;
  set({ ...cur, [part]: { ...cur[part], ...Object.fromEntries(items.map((i) => [i.id, i])) } });
}

/* ---------- pantry ---------- */

/** Pantry id for an ingredient: the same ingredient gets the same id on every device. */
export const pantryId = (food: string | undefined, name: string) => itemKey(food, name).replace(/ /g, '-').slice(0, 80);

/** Adds or removes pantry entries (id: pantryId(), or a candidate's key). */
export function setInPantry(items: { id?: string; name: string; food?: string }[], on: boolean) {
  const cur = kitchen.value.pantry;
  patch(
    'pantry',
    items.map((i) => {
      const id = i.id ?? pantryId(i.food, i.name);
      const prev = cur[id];
      return on
        ? ({ id, at: stampAfter(prev), name: i.name, ...(i.food ? { food: i.food } : {}) } as PantryItem)
        : ({ id, at: stampAfter(prev), name: '', del: true } as PantryItem);
    }),
  );
}

export function clearPantry() {
  setInPantry(
    Object.values(kitchen.value.pantry).filter((p) => !p.del),
    false,
  );
}

/* ---------- week plan ---------- */

export function addPlan(e: { date: string; slot: MealSlot; recipeId?: string; title?: string; servings?: number }): string {
  const id = newId('p');
  patch('plan', [{ id, at: stampAfter(), ...e } as PlanEntry]);
  return id;
}

export function updatePlan(id: string, change: Partial<Pick<PlanEntry, 'date' | 'slot' | 'servings' | 'title'>>) {
  const prev = kitchen.value.plan[id];
  if (!prev || prev.del) return;
  patch('plan', [{ ...prev, ...change, at: stampAfter(prev) }]);
}

export function removePlan(id: string) {
  const prev = kitchen.value.plan[id];
  if (!prev) return;
  patch('plan', [{ id, at: stampAfter(prev), date: prev.date, slot: prev.slot, del: true }]);
}

/* ---------- my receipts (the prices are shared without names; see domain/prices.ts) ---------- */

export function addReceipt(r: Omit<Receipt, 'at'>) {
  patch('receipts', [{ ...r, at: stampAfter(kitchen.value.receipts[r.id]) }]);
}

export function removeReceipt(id: string) {
  const prev = kitchen.value.receipts[id];
  if (!prev) return;
  patch('receipts', [{ id, at: stampAfter(prev), date: prev.date, store: prev.store, n: prev.n, del: true }]);
}

/* ---------- shopping list ---------- */

export function addShop(items: { name: string; amount?: number; unit?: Unit; food?: string; recipes?: string[] }[]) {
  patch(
    'shop',
    items.map((i) => {
      const item: ShopItem = { id: newId('s'), at: stampAfter(), name: i.name };
      if (i.amount) item.amount = i.amount;
      if (i.unit) item.unit = i.unit;
      if (i.food) item.food = i.food;
      if (i.recipes?.length) item.recipes = i.recipes;
      return item;
    }),
  );
}

export function setShopDone(id: string, done: boolean) {
  const prev = kitchen.value.shop[id];
  if (!prev || prev.del) return;
  const { done: _, ...rest } = prev;
  patch('shop', [{ ...rest, ...(done ? { done: true } : {}), at: stampAfter(prev) }]);
}

export function removeShop(ids: string[]) {
  const cur = kitchen.value.shop;
  patch(
    'shop',
    ids.filter((id) => cur[id]).map((id) => ({ id, at: stampAfter(cur[id]), name: '', del: true }) as ShopItem),
  );
}

/* ---------- settings of this device ---------- */

export interface KitchenSettings {
  /** Assume salt, pepper, oil and water are at home. */
  basics: boolean;
  /** Recipes may miss up to this many ingredients in "What can I cook". */
  maxMissing: number;
}

function loadSettings(): KitchenSettings {
  const base: KitchenSettings = { basics: true, maxMissing: 2 };
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    if (v && typeof v === 'object') {
      if (typeof v.basics === 'boolean') base.basics = v.basics;
      if ([0, 1, 2, 3].includes(v.maxMissing)) base.maxMissing = v.maxMissing;
    }
  } catch {
    /* defaults */
  }
  return base;
}

export const kitchenSettings = signal<KitchenSettings>(loadSettings());

export function setKitchenSettings(change: Partial<KitchenSettings>) {
  kitchenSettings.value = { ...kitchenSettings.value, ...change };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(kitchenSettings.value));
  } catch {
    /* memory only */
  }
}

/** Removes everything (privacy page: "delete the data on this device"). */
export function forgetKitchen() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(SETTINGS_KEY);
  } catch {
    /* ignore */
  }
  kitchen.value = emptyKitchen();
}
