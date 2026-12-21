import { useEffect, useMemo, useState } from 'preact/hooks';
import { foodById, loadCatalog } from '../../data/foods';
import { kitchen } from '../../data/kitchen';
import { prices, priceSync, products, storeById, stores, syncPrices } from '../../data/prices';
import { me } from '../../data/session';
import { addDays, isoDay, live, type ShopItem } from '../../domain/kitchen';
import { chainNames, estimateList, type Region } from '../../domain/prices';
import { t, tn } from '../../i18n';
import { Icon } from '../icons';
import { money, productTitle } from './format';
import { hrefProduct, mainCurrency } from './PricesPage';

/** Synced at most once a few minutes while the shopping list is open. */
const FRESH_MS = 5 * 60_000;

/**
 * On the shopping list (members only): what the open items cost at the chains with the most of them,
 * by the group's latest regular prices, and per item where it is cheapest. Computed on the device;
 * the list itself never leaves it.
 */
export function PriceHints({ items }: { items: ShopItem[] }) {
  const signedIn = !!me.value;
  useEffect(() => {
    if (!signedIn) return;
    const at = priceSync.value.at ?? 0;
    if (Date.now() - at > FRESH_MS) void syncPrices();
    void loadCatalog().catch(() => {});
  }, [signedIn]);
  const regions = useMemo(() => {
    const seen = new Map<string, Region & { label: string }>();
    for (const s of stores.value) if (!s.deleted) seen.set(`${s.country}|${s.city.toLowerCase()}`, { country: s.country, city: s.city, label: `${s.city} (${s.country})` });
    return [...seen.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label));
  }, [stores.value]);
  // Default region: where the member shopped last.
  const lastCity = useMemo(() => {
    const last = live(kitchen.value.receipts).sort((a, b) => b.date.localeCompare(a.date))[0];
    const s = last && storeById.value.get(last.store);
    return s ? `${s.country}|${s.city.toLowerCase()}` : '';
  }, [kitchen.value.receipts, storeById.value]);
  const [where, setWhere] = useState<string | null>(null);
  const key = where ?? lastCity;
  const region = regions.find(([k]) => k === key)?.[1];
  const [open, setOpen] = useState(false);

  const currency = mainCurrency(prices.value);
  const est = useMemo(
    () =>
      estimateList(items, products.value, prices.value, storeById.value, {
        since: addDays(isoDay(new Date()), -180),
        currency,
        ...(region ? { region } : {}),
        pieceGrams: (food) => foodById.value.get(food)?.portions.piece,
      }),
    [items, products.value, prices.value, storeById.value, currency, key, foodById.value],
  );
  if (!signedIn || !items.length || !prices.value.length) return null;
  const names = chainNames(stores.value);
  const known = est.items.size;
  const best = est.chains[0];

  return (
    <section class="detail-section price-hints">
      <div class="section-head">
        <h2>
          <Icon name="tag" size={18} /> <span>{t('hints.title')}</span>
        </h2>
        {regions.length > 1 && (
          <label class="select">
            <span class="visually-hidden">{t('prices.where')}</span>
            <select value={key} onChange={(e) => setWhere(e.currentTarget.value)}>
              <option value="">{t('prices.everywhere')}</option>
              {regions.map(([k, r]) => (
                <option key={k} value={k}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!known ? (
        <p class="muted small">{t('hints.none')}</p>
      ) : (
        <>
          <p class="muted small">{t('hints.known', { n: known, total: items.length })}</p>
          {est.chains.length >= 2 && est.sameN > 0 ? (
            <ul class="hint-chains">
              {est.chains.map((c) => (
                <li key={c.chain} class={c === best ? 'is-best' : ''}>
                  <span class="hint-chain">{names.get(c.chain) ?? c.chain}</span>
                  <span class="hint-total">
                    <strong>{money(c.same, currency)}</strong>
                    {c !== best && <span class="muted small"> +{money(c.same - best.same, currency)}</span>}
                    {c === best && <span class="tag-best"> {t('prices.cheapest')}</span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {est.chains.length >= 2 && est.sameN > 0 && <p class="muted small">{tn('hints.same', est.sameN)}</p>}
          <button type="button" class="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
            {t(open ? 'hints.hideItems' : 'hints.showItems')}
          </button>
          {open && (
            <ul class="price-list hint-items">
              {items
                .filter((i) => est.items.has(i.id))
                .map((i) => {
                  const offers = est.items.get(i.id)!;
                  const top = offers[0];
                  return (
                    <li key={i.id}>
                      <a class="price-row" href={hrefProduct(top.product.id)}>
                        <span class="price-row-main">
                          <strong>{i.name}</strong>
                          <span class="muted small">
                            {productTitle(top.product)}
                            {offers.length > 1 && ` · ${offers.slice(1, 3).map((o) => `${names.get(o.chain) ?? o.chain} ${money(o.cost, currency)}`).join(' · ')}`}
                          </span>
                        </span>
                        <span class="price-row-value">
                          <strong>{money(top.cost, currency)}</strong>
                          <span class="muted small">{names.get(top.chain) ?? top.chain}</span>
                        </span>
                      </a>
                    </li>
                  );
                })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
