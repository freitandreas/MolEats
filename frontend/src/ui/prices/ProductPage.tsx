import { useEffect, useMemo } from 'preact/hooks';
import { foodById } from '../../data/foods';
import { addShop } from '../../data/kitchen';
import { prices, priceSync, productById, products, storeById, stores, syncPrices } from '../../data/prices';
import { me, requireSignIn } from '../../data/session';
import { addDays, isoDay } from '../../domain/kitchen';
import { chainKey, chainNames, latestByChain, productTrend, regularUnit, type PriceRow } from '../../domain/prices';
import { formatDay, lt, t } from '../../i18n';
import { PageTop } from '../account/ProfilePage';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { chainSlot, money, pctText, productSub, productTitle, qtyText, storeText, unitText } from './format';
import { hrefChain, hrefStore } from './PlacesPages';
import { PriceChart, type ChartSeries } from './PriceChart';
import { mainCurrency, ProductRow } from './PricesPage';

const SHOW_ROWS = 30;

export function ProductPage({ id }: { id: string }) {
  const signedIn = !!me.value;
  useEffect(() => {
    if (signedIn) void syncPrices();
  }, [signedIn]);
  const p = productById.value.get(id);
  if (!signedIn || !p || p.deleted) {
    return (
      <div class="detail page">
        <PageTop fallback="#/recipes/prices" />
        {!signedIn ? (
          <div class="prices-signin">
            <p>{t('prices.signIn')}</p>
            <button type="button" class="btn btn-primary" onClick={() => requireSignIn('signin.reason.prices')}>
              {t('account.signIn')}
            </button>
          </div>
        ) : (
          <p class="muted">{priceSync.value.state === 'loading' ? t('common.loading') : t('prices.productNotFound')}</p>
        )}
      </div>
    );
  }
  return <ProductBody id={id} />;
}

function ProductBody({ id }: { id: string }) {
  const p = productById.value.get(id)!;
  const rows = useMemo(() => prices.value.filter((r) => r.productId === id && !r.deleted && storeById.value.has(r.storeId)), [prices.value, storeById.value, id]);
  const currency = mainCurrency(rows);
  const names = chainNames(stores.value);
  const allChains = [...names.keys()];
  const latest = latestByChain(rows, storeById.value, id, addDays(isoDay(new Date()), -365)).filter((x) => x.row.currency === currency);
  const series: ChartSeries[] = useMemo(() => {
    const by = new Map<string, PriceRow[]>();
    for (const r of rows) {
      if (r.currency !== currency) continue;
      const c = chainKey(storeById.value.get(r.storeId)!.chain);
      by.set(c, [...(by.get(c) ?? []), r]);
    }
    return [...by].map(([chain, list]) => ({ chain, name: names.get(chain) ?? chain, slot: chainSlot(chain, allChains), rows: list })).sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, currency, stores.value]);
  const per = latest[0]?.row.per ?? rows[0]?.per ?? 'pack';
  const food = p.food ? foodById.value.get(p.food) : undefined;
  const sameFood = p.food ? products.value.filter((x) => x.food === p.food && x.id !== p.id && !x.deleted).slice(0, 12) : [];
  const history = [...rows].sort((a, b) => b.date.localeCompare(a.date) || (b.rev ?? 0) - (a.rev ?? 0));
  const cheapest = latest.length > 1 ? latest[0] : undefined;
  const trend = productTrend(rows.filter((r) => r.currency === currency), storeById.value, id, addDays(isoDay(new Date()), -365));

  return (
    <div class="detail page product-page">
      <PageTop fallback="#/recipes/prices" />
      <h1>{productTitle(p)}</h1>
      <p class="muted">{[productSub(p), p.aisle && t(`aisle.${p.aisle}`), food && lt(food.name)].filter(Boolean).join(' · ')}</p>
      <div class="form-actions start">
        <button
          type="button"
          class="btn"
          onClick={() => {
            addShop([{ name: productTitle(p), ...(p.food ? { food: p.food } : {}) }]);
            showNotice(t('prices.addedToList'));
          }}
        >
          <Icon name="cart" size={16} /> {t('prices.addToList')}
        </button>
      </div>

      <section class="detail-section">
        <h2>{t('prices.whereNow')}</h2>
        {latest.length ? (
          <ul class="price-list">
            {latest.map(({ chain, row, store }) => (
              <li key={chain}>
                <div class={`price-row${cheapest && cheapest.chain === chain ? ' is-best' : ''}`}>
                  <span class="price-row-main">
                    <strong>
                      <a href={hrefChain(chain)}>{names.get(chain) ?? chain}</a>
                      {cheapest && cheapest.chain === chain && <span class="tag-best"> {t('prices.cheapest')}</span>}
                    </strong>
                    <span class="muted small">
                      <a href={hrefStore(store.id)}>{storeText(store).replace(`${store.chain} · `, '') || store.chain}</a> · {formatDay(new Date(row.date))}
                      {row.regular ? ` · ${t('prices.onOffer', { price: money(row.price, row.currency) })}` : ''}
                    </span>
                  </span>
                  <span class="price-row-value">
                    <strong>{money(row.regular ?? row.price, row.currency)}</strong>
                    {row.per !== 'pack' && <span class="muted small">{unitText(regularUnit(row), row.per, row.currency)}</span>}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p class="muted">{t('prices.noRecent')}</p>
        )}
      </section>

      {rows.length >= 2 && (
        <section class="detail-section">
          <h2>{t('prices.history')}</h2>
          {trend && Math.abs(trend.change) >= 0.005 && (
            <p class="trend-hero">
              <strong class={trend.change > 0 ? 'is-up' : 'is-down'}>{pctText(trend.change)}</strong> <span>{t('trends.productSince', { day: formatDay(new Date(trend.from)) })}</span>
            </p>
          )}
          <PriceChart series={series} per={per} currency={currency} />
          <p class="muted small">{t('prices.chartHint')}</p>
        </section>
      )}

      <section class="detail-section">
        <h2>{t('prices.allPrices', { n: rows.length })}</h2>
        <table class="price-table">
          <thead>
            <tr>
              <th scope="col">{t('receipt.date')}</th>
              <th scope="col">{t('receipt.store')}</th>
              <th scope="col" class="num">
                {t('receipt.price')}
              </th>
              {per !== 'pack' && (
                <th scope="col" class="num">
                  {t(`prices.perHead.${per}`)}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {history.slice(0, SHOW_ROWS).map((r) => {
              const s = storeById.value.get(r.storeId)!;
              return (
                <tr key={r.id}>
                  <td>{formatDay(new Date(r.date))}</td>
                  <td>
                    {storeText(s)}
                    {r.source === 'shelf' && <span class="muted small"> · {t('prices.fromShelf')}</span>}
                  </td>
                  <td class="num">
                    {money(r.price, r.currency)}
                    {r.regular ? <span class="muted small"> ({t('prices.insteadOf', { price: money(r.regular, r.currency) })})</span> : null}
                    {r.qty !== 1 && !p.loose && <span class="muted small"> · {qtyText(r, false)}</span>}
                  </td>
                  {per !== 'pack' && <td class="num">{money(regularUnit(r), r.currency)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
        {history.length > SHOW_ROWS && <p class="muted small">{t('prices.olderHidden', { n: history.length - SHOW_ROWS })}</p>}
      </section>

      {sameFood.length > 0 && (
        <section class="detail-section">
          <h2>{t('prices.sameFood')}</h2>
          <ul class="price-list">
            {sameFood.map((x) => (
              <ProductRow key={x.id} product={x} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
