import { computed, effect, signal } from '@preact/signals';
import type { PriceRow, Product, Store } from '../domain/prices';
import type { Tables, WriteResult } from '../types';
import { apiConfigured, callApi, type ApiError } from './api';
import { loadKey, saveKey } from './local';
import { applySync, applyWrite, emptyReplica, type Replica } from './replica';
import { me } from './session';
import { errorText } from '../errors';

/**
 * The group's grocery prices (stores, products, prices). Members only, so they are loaded by the price
 * pages (not with the public data) and kept in IndexedDB under their own key; signing out removes them.
 */
const KEY = 'prices';

export const priceData = signal<Replica>(emptyReplica());
export const priceSync = signal<{ state: 'idle' | 'loading' | 'error'; error?: string; at?: number }>({ state: 'idle' });

const rows = <T>(name: string) => computed(() => (priceData.value.tables[name] ?? []) as T[]);
export const stores = rows<Store>('Stores');
export const products = rows<Product>('Products');
export const prices = rows<PriceRow>('Prices');
export const storeById = computed(() => new Map(stores.value.map((s) => [s.id, s])));
export const productById = computed(() => new Map(products.value.map((p) => [p.id, p])));
export const priceById = computed(() => new Map(prices.value.map((p) => [p.id, p])));

let loaded: Promise<void> | null = null;
let inFlight: Promise<void> | null = null;

function set(next: Replica) {
  if (next === priceData.value) return;
  priceData.value = next;
  void saveKey(KEY, next);
}

/** Local copy first (once), then the changes from the server. Concurrent calls share one request. */
export function syncPrices(): Promise<void> {
  if (!me.value || !apiConfigured()) return Promise.resolve();
  loaded ??= loadKey<Replica>(KEY).then((local) => {
    if (local?.tables && priceData.value.rev === 0) priceData.value = local;
  });
  inFlight ??= (async () => {
    await loaded;
    priceSync.value = { ...priceSync.value, state: 'loading' };
    try {
      const { rev, epoch } = priceData.value;
      const res = await callApi<{ rev: number; epoch: string; reset?: boolean; upToDate?: boolean; tables?: Tables }>('prices.sync', { since: rev, epoch });
      set(applySync(priceData.value, res));
      priceSync.value = { state: 'idle', at: Date.now() };
    } catch (e) {
      priceSync.value = { state: 'error', error: errorText(e as ApiError) };
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Calls a price write and puts the changed rows on screen at once. */
export async function writePrices<T extends WriteResult>(action: string, args: object): Promise<T> {
  const res = await callApi<T>(action, args, 60_000);
  if (res?.tables) set(applyWrite(priceData.value, res));
  return res;
}

// Members only: signing out removes the prices from this device.
effect(() => {
  if (me.value === null && priceData.peek().rev !== 0) {
    priceData.value = emptyReplica();
    void saveKey(KEY, null);
  }
});
