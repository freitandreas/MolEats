import { useEffect, useMemo } from 'preact/hooks';
import { kitchen } from '../../data/kitchen';
import { prices, priceSync, productById, storeById, stores, syncPrices } from '../../data/prices';
import { me, requireSignIn } from '../../data/session';
import { addDays, isoDay, live } from '../../domain/kitchen';
import { chainIndex, chainKey, chainNames, changeOf, monthsUpTo, priceTrends, regularUnit, trendChange, type PriceRow, type Store } from '../../domain/prices';
import { formatDay, t, tn } from '../../i18n';
import { PageTop } from '../account/ProfilePage';
import { ChangeBadge, chainSlot, money, pctText, productSub, productTitle, storeText, unitText } from './format';
import { hrefProduct, hrefReceipt, mainCurrency } from './PricesPage';
import { monthText, TrendChart, TrendTable, type TrendSeries } from './TrendChart';

export const hrefChain = (key: string) => `#/prices/chain/${encodeURIComponent(key)}`;
export const hrefStore = (id: string) => `#/prices/store/${encodeURIComponent(id)}`;

const today = () => isoDay(new Date());
const MONTHS = 12;

function MembersOnly({ children }: { children: preact.ComponentChildren }) {
  const signedIn = !!me.value;
  useEffect(() => {
    if (signedIn) void syncPrices();
  }, [signedIn]);
  if (signedIn) return <>{children}</>;
  return (
    <div class="detail page">
      <PageTop fallback="#/recipes/prices" />
      <div class="prices-signin">
        <p>{t('prices.signIn')}</p>
        <button type="button" class="btn btn-primary" onClick={() => requireSignIn('signin.reason.prices')}>
          {t('account.signIn')}
        </button>
      </div>
    </div>
  );
}

/** "+3 % since Jan 2026" for a trend, or null. */
function TrendLine({ points, label }: { points: TrendSeries['points'] | undefined; label: string }) {
  const c = trendChange(points);
  if (c === null || !points) return null;
  return (
    <p class="trend-hero">
      <strong class={c > 0.005 ? 'is-up' : c < -0.005 ? 'is-down' : ''}>{pctText(c)}</strong> <span>{t('trends.since', { what: label, month: monthText(points[0].month) })}</span>
    </p>
  );
}

/** Products seen here: their latest regular price, and the change since the price before it here. */
function ProductsHere({ rows, currency }: { rows: PriceRow[]; currency: string }) {
  const list = useMemo(() => {
    const by = new Map<string, PriceRow[]>();
    for (const r of rows) if (r.currency === currency) by.set(r.productId, [...(by.get(r.productId) ?? []), r]);
    return [...by]
      .map(([productId, list]) => {
        list.sort((a, b) => a.date.localeCompare(b.date) || (a.rev ?? 0) - (b.rev ?? 0));
        const last = list[list.length - 1];
        const before = [...list].reverse().find((r) => r.date < last.date);
        return { product: productById.value.get(productId), last, change: before ? changeOf(before, last) : 0 };
      })
      .filter((x) => x.product && !x.product.deleted)
      .sort((a, b) => b.last.date.localeCompare(a.last.date));
  }, [rows, currency, productById.value]);
  if (!list.length) return <p class="muted">{t('prices.noRecent')}</p>;
  return (
    <ul class="price-list">
      {list.slice(0, 60).map(({ product, last, change }) => (
        <li key={product!.id}>
          <a class="price-row" href={hrefProduct(product!.id)}>
            <span class="price-row-main">
              <strong>{productTitle(product!)}</strong>
              <span class="muted small">{[productSub(product!), formatDay(new Date(last.date))].filter(Boolean).join(' · ')}</span>
            </span>
            <span class="price-row-value">
              <strong>{money(last.regular ?? last.price, last.currency)}</strong>
              {last.per !== 'pack' && <span class="muted small">{unitText(regularUnit(last), last.per, last.currency)}</span>}
              {Math.abs(change) >= 0.01 && <ChangeBadge change={change} />}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ChainPage({ chain }: { chain: string }) {
  return (
    <MembersOnly>
      <ChainBody chain={chain} />
    </MembersOnly>
  );
}

function ChainBody({ chain }: { chain: string }) {
  const all = prices.value;
  const currency = mainCurrency(all);
  const names = chainNames(stores.value);
  const name = names.get(chain) ?? chain;
  const own = stores.value.filter((s) => !s.deleted && chainKey(s.chain) === chain);
  const ids = new Set(own.map((s) => s.id));
  const rows = useMemo(() => all.filter((r) => !r.deleted && ids.has(r.storeId)), [all, stores.value, chain]);
  const months = monthsUpTo(today(), MONTHS);
  const trends = useMemo(
    () => ({
      chain: priceTrends(all, storeById.value, { currency, months, groupOf: (s) => (chainKey(s.chain) === chain ? chain : null) }).get(chain),
      all: priceTrends(all, storeById.value, { currency, months, groupOf: () => 'all' }).get('all'),
    }),
    [all, storeById.value, currency, chain],
  );
  const index = chainIndex(all, productById.value, storeById.value, { since: addDays(today(), -120), currency }).find((i) => i.chain === chain);
  const series: TrendSeries[] = [
    ...(trends.all ? [{ key: 'all', name: t('trends.allShops'), slot: 0, points: trends.all }] : []),
    ...(trends.chain ? [{ key: chain, name, slot: chainSlot(chain, [...names.keys()]), points: trends.chain }] : []),
  ];
  const count = (s: Store) => rows.filter((r) => r.storeId === s.id).length;

  if (!own.length) {
    return (
      <div class="detail page">
        <PageTop fallback="#/recipes/prices" />
        <p class="muted">{priceSync.value.state === 'loading' ? t('common.loading') : t('trends.chainNotFound')}</p>
      </div>
    );
  }
  return (
    <div class="detail page chain-page">
      <PageTop fallback="#/recipes/prices" />
      <h1>{name}</h1>
      <p class="muted">
        {tn('trends.stores', own.length)} · {tn('trends.prices', rows.length)}
        {index ? ` · ${index.index === 100 ? t('prices.average') : t(index.index > 100 ? 'prices.pctDearer' : 'prices.pctCheaper', { n: Math.abs(index.index - 100) })}` : ''}
      </p>
      <section class="detail-section">
        <h2>{t('trends.title')}</h2>
        <TrendLine points={trends.chain} label={name} />
        {trendChange(trends.chain) !== null ? (
          <>
            <TrendChart series={series} months={months} label={t('trends.chartLabel', { what: name })} />
            <TrendTable series={series} />
          </>
        ) : (
          <p class="muted">{t('trends.notYet')}</p>
        )}
      </section>
      <section class="detail-section">
        <h2>{t('trends.storesTitle')}</h2>
        <ul class="price-list">
          {own.map((s) => (
            <li key={s.id}>
              <a class="price-row" href={hrefStore(s.id)}>
                <span class="price-row-main">
                  <strong>{storeText(s).replace(`${s.chain} · `, '') || s.chain}</strong>
                  <span class="muted small">{[s.postcode, s.city, s.country].filter(Boolean).join(' ')}</span>
                </span>
                <span class="price-row-value muted small">{tn('trends.prices', count(s))}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <section class="detail-section">
        <h2>{t('trends.productsHere')}</h2>
        <ProductsHere rows={rows} currency={currency} />
      </section>
    </div>
  );
}

export function StorePage({ id }: { id: string }) {
  return (
    <MembersOnly>
      <StoreBody id={id} />
    </MembersOnly>
  );
}

function StoreBody({ id }: { id: string }) {
  const s = storeById.value.get(id);
  const all = prices.value;
  const rows = useMemo(() => all.filter((r) => !r.deleted && r.storeId === id), [all, id]);
  const currency = s?.currency || mainCurrency(rows);
  const months = monthsUpTo(today(), MONTHS);
  const names = chainNames(stores.value);
  const chain = s ? chainKey(s.chain) : '';
  const trends = useMemo(
    () =>
      s
        ? {
            store: priceTrends(all, storeById.value, { currency, months, byStore: true, groupOf: (x) => (x.id === id ? id : null) }).get(id),
            chain: priceTrends(all, storeById.value, { currency, months, groupOf: (x) => (chainKey(x.chain) === chain ? chain : null) }).get(chain),
          }
        : { store: undefined, chain: undefined },
    [all, storeById.value, id, currency],
  );
  const receipts = live(kitchen.value.receipts)
    .filter((r) => r.store === id)
    .sort((a, b) => b.date.localeCompare(a.date));

  if (!s || s.deleted) {
    return (
      <div class="detail page">
        <PageTop fallback="#/recipes/prices" />
        <p class="muted">{priceSync.value.state === 'loading' ? t('common.loading') : t('trends.storeNotFound')}</p>
      </div>
    );
  }
  const where = storeText(s).replace(`${s.chain} · `, '');
  const label = `${s.chain}${where && where !== s.chain ? `, ${where}` : ''}`;
  const series: TrendSeries[] = [
    ...(trends.chain ? [{ key: 'chain', name: t('trends.allOf', { chain: names.get(chain) ?? s.chain }), slot: 0, points: trends.chain }] : []),
    ...(trends.store ? [{ key: id, name: t('trends.thisStore'), slot: chainSlot(chain, [...names.keys()]), points: trends.store }] : []),
  ];
  return (
    <div class="detail page store-page">
      <PageTop fallback="#/recipes/prices" />
      <h1>{s.chain}</h1>
      <p class="muted">
        {[where, [s.postcode, s.city].filter(Boolean).join(' '), s.country].filter(Boolean).join(' · ')} ·{' '}
        <a href={hrefChain(chain)}>{t('trends.allStoresOf', { chain: names.get(chain) ?? s.chain })}</a>
      </p>
      <section class="detail-section">
        <h2>{t('trends.title')}</h2>
        <TrendLine points={trends.store} label={label} />
        {trendChange(trends.store) !== null ? (
          <>
            <TrendChart series={series} months={months} label={t('trends.chartLabel', { what: label })} />
            <TrendTable series={series} />
          </>
        ) : (
          <p class="muted">{t('trends.notYet')}</p>
        )}
      </section>
      <section class="detail-section">
        <h2>{t('trends.productsHere')}</h2>
        <ProductsHere rows={rows} currency={currency} />
      </section>
      {receipts.length > 0 && (
        <section class="detail-section">
          <h2>{t('prices.myReceipts', { n: receipts.length })}</h2>
          <ul class="price-list">
            {receipts.map((r) => (
              <li key={r.id}>
                <a class="price-row" href={hrefReceipt(r.id)}>
                  <span class="price-row-main">
                    <strong>{formatDay(new Date(r.date), true)}</strong>
                    <span class="muted small">{r.shelf ? t('prices.shelfPrices', { n: r.n }) : tn('prices.lines', r.n)}</span>
                  </span>
                  {r.total ? <span class="price-row-value">{money(r.total, r.currency ?? 'EUR')}</span> : null}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
