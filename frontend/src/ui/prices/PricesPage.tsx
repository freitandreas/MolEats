import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { kitchen } from '../../data/kitchen';
import { prices, priceSync, productById, products, storeById, stores, syncPrices } from '../../data/prices';
import { me, requireSignIn } from '../../data/session';
import { addDays, isoDay, live } from '../../domain/kitchen';
import { chainIndex, chainKey, chainNames, latestByChain, monthsUpTo, priceChanges, priceTrends, regularOf, regularUnit, searchProducts, trendChange, type PriceChange, type Product, type Region } from '../../domain/prices';
import { formatDay, t, tn } from '../../i18n';
import { FeedbackLink } from '../feedback';
import { Icon } from '../icons';
import { RecipeTabs } from '../recipe/RecipeTabs';
import { ChangeBadge, chainSlot, money, pctText, productSub, productTitle, storeText, unitText } from './format';
import { hrefChain } from './PlacesPages';
import { monthText, TrendChart, TrendTable, type TrendSeries } from './TrendChart';

const today = () => isoDay(new Date());
export const hrefProduct = (id: string) => `#/prices/product/${encodeURIComponent(id)}`;
export const hrefReceipt = (id: string) => `#/prices/receipt/${id}`;

/** The currency most prices are in (comparisons stay within one currency). */
export function mainCurrency(rows: { currency: string }[]): string {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.currency, (n.get(r.currency) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'EUR';
}

export function PricesPage() {
  const signedIn = !!me.value;
  useEffect(() => {
    if (signedIn) void syncPrices();
  }, [signedIn]);
  return (
    <div class="list kitchen-page prices-page">
      <RecipeTabs />
      <div class="list-head">
        <h1 class="list-title">{t('prices.title')}</h1>
      </div>
      <p class="muted prices-intro">{t('prices.intro')}</p>
      <p class="kitchen-note prices-note muted small">
        <Icon name="shield" size={14} />
        <span>
          {t('prices.privacyNote')} <a href="#/privacy">{t('kitchen.privacy')}</a>
        </span>
      </p>
      {signedIn ? (
        <PricesBody />
      ) : (
        <div class="prices-signin">
          <p>{t('prices.signIn')}</p>
          <button type="button" class="btn btn-primary" onClick={() => requireSignIn('signin.reason.prices')}>
            {t('account.signIn')}
          </button>
        </div>
      )}
      <FeedbackLink area="prices" />
    </div>
  );
}

function PricesBody() {
  const sync = priceSync.value;
  const all = prices.value;
  const [query, setQuery] = useState('');
  const found = useMemo(() => (query.trim().length >= 2 ? searchProducts(query, products.value, 20) : []), [query, products.value]);
  const receipts = live(kitchen.value.receipts).sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);

  return (
    <>
      <div class="prices-actions">
        <a class="btn btn-primary" href="#/prices/receipt">
          <Icon name="receipt" size={18} /> {t('prices.addReceipt')}
        </a>
        <a class="btn" href="#/prices/shelf">
          <Icon name="tag" size={18} /> {t('prices.addShelf')}
        </a>
      </div>
      {sync.state === 'error' && (
        <p class="form-error">
          {sync.error}{' '}
          <button type="button" class="link-btn" onClick={() => void syncPrices()}>
            {t('common.retry')}
          </button>
        </p>
      )}
      {sync.state === 'loading' && !all.length && <p class="muted">{t('common.loading')}</p>}

      <section class="detail-section">
        <h2>{t('prices.find')}</h2>
        <label class="field">
          <span class="visually-hidden">{t('prices.findHint')}</span>
          <input type="search" value={query} placeholder={t('prices.findHint')} autoComplete="off" onInput={(e) => setQuery(e.currentTarget.value)} />
        </label>
        {query.trim().length >= 2 &&
          (found.length ? (
            <ul class="price-list">
              {found.map((p) => (
                <ProductRow key={p.id} product={p} />
              ))}
            </ul>
          ) : (
            <p class="muted">{t('prices.noProduct')}</p>
          ))}
      </section>

      <Changes />
      <Markets />
      <Trends />

      <section class="detail-section">
        <h2>{t('prices.myReceipts', { n: receipts.length })}</h2>
        {receipts.length ? (
          <ul class="price-list">
            {receipts.map((r) => {
              const s = storeById.value.get(r.store);
              return (
                <li key={r.id}>
                  <a class="price-row" href={hrefReceipt(r.id)}>
                    <span class="price-row-main">
                      <strong>{s ? storeText(s) : t('prices.unknownStore')}</strong>
                      <span class="muted small">
                        {formatDay(new Date(r.date), true)} · {r.shelf ? t('prices.shelfPrices', { n: r.n }) : tn('prices.lines', r.n)}
                      </span>
                    </span>
                    {r.total ? <span class="price-row-value">{money(r.total, r.currency ?? 'EUR')}</span> : null}
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <p class="muted">{t('prices.noReceipts')}</p>
        )}
      </section>
    </>
  );
}

export function ProductRow({ product }: { product: Product }) {
  const latest = latestByChain(prices.value, storeById.value, product.id, addDays(today(), -365));
  const names = chainNames(stores.value);
  const best = latest[0];
  return (
    <li>
      <a class="price-row" href={hrefProduct(product.id)}>
        <span class="price-row-main">
          <strong>{productTitle(product)}</strong>
          <span class="muted small">{productSub(product)}</span>
        </span>
        {best && (
          <span class="price-row-value">
            {unitText(regularUnit(best.row), best.row.per, best.row.currency)}
            <span class="muted small">{latest.length > 1 ? t('prices.cheapestAt', { chain: names.get(best.chain) ?? best.chain }) : names.get(best.chain) ?? best.chain}</span>
          </span>
        )}
      </a>
    </li>
  );
}

const SHOW_CHANGES = 8;

function Changes() {
  const [dir, setDir] = useState<'up' | 'down'>('up');
  const [all, setAll] = useState(false);
  const changes = useMemo(() => priceChanges(prices.value, storeById.value, addDays(today(), -90)), [prices.value, storeById.value]);
  const list = changes.filter((c) => (dir === 'up' ? c.change > 0 : c.change < 0));
  return (
    <section class="detail-section">
      <div class="section-head">
        <h2>{t('prices.changes')}</h2>
        <div class="segmented segmented-sm" role="group" aria-label={t('prices.changes')}>
          {(['up', 'down'] as const).map((d) => (
            <button key={d} type="button" class={dir === d ? 'active' : ''} aria-pressed={dir === d} onClick={() => setDir(d)}>
              {t(d === 'up' ? 'prices.dearer' : 'prices.cheaper')}
            </button>
          ))}
        </div>
      </div>
      <p class="muted small">{t('prices.changesHint')}</p>
      {list.length ? (
        <>
          <ul class="price-list">
            {(all ? list : list.slice(0, SHOW_CHANGES)).map((c) => (
              <ChangeRow key={`${c.productId}|${c.chain}`} c={c} />
            ))}
          </ul>
          {!all && list.length > SHOW_CHANGES && (
            <button type="button" class="link-btn" onClick={() => setAll(true)}>
              {t('cook.showAll', { n: list.length })}
            </button>
          )}
        </>
      ) : (
        <p class="muted">{t(dir === 'up' ? 'prices.noDearer' : 'prices.noCheaper')}</p>
      )}
    </section>
  );
}

function ChangeRow({ c }: { c: PriceChange }) {
  const p = productById.value.get(c.productId);
  const names = chainNames(stores.value);
  if (!p) return null;
  return (
    <li>
      <a class="price-row" href={hrefProduct(p.id)}>
        <span class="price-row-main">
          <strong>{productTitle(p)}</strong>
          <span class="muted small">
            {[names.get(c.chain) ?? c.chain, productSub(p)].filter(Boolean).join(' · ')} · {formatDay(new Date(c.to.date))}
          </span>
        </span>
        <span class="price-row-value">
          <ChangeBadge change={c.change} />
          <span class="muted small">
            {money(regularOf(c.from), c.from.currency)} → {money(regularOf(c.to), c.to.currency)}
          </span>
        </span>
      </a>
    </li>
  );
}

/** The region the markets and trends are about ('' = everywhere), kept while moving around. */
const priceRegion = signal('');

function usePlaces() {
  return useMemo(() => {
    const seen = new Map<string, Region & { label: string }>();
    for (const s of stores.value) if (!s.deleted) seen.set(`${s.country}|${s.city.toLowerCase()}`, { country: s.country, city: s.city, label: `${s.city} (${s.country})` });
    return [...seen.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label));
  }, [stores.value]);
}

function RegionSelect({ places }: { places: [string, Region & { label: string }][] }) {
  if (places.length < 2) return null;
  return (
    <label class="select">
      <span class="visually-hidden">{t('prices.where')}</span>
      <select value={priceRegion.value} onChange={(e) => (priceRegion.value = e.currentTarget.value)}>
        <option value="">{t('prices.everywhere')}</option>
        {places.map(([k, r]) => (
          <option key={k} value={k}>
            {r.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Markets() {
  const all = prices.value;
  const currency = mainCurrency(all);
  const places = usePlaces();
  const where = priceRegion.value;
  const region = places.find(([k]) => k === where)?.[1];
  const index = useMemo(
    () => chainIndex(all, productById.value, storeById.value, { since: addDays(today(), -120), currency, ...(region ? { region } : {}) }),
    [all, productById.value, storeById.value, currency, where],
  );
  const names = chainNames(stores.value);
  const max = Math.max(10, ...index.map((i) => Math.abs(i.index - 100)));
  return (
    <section class="detail-section">
      <div class="section-head">
        <h2>{t('prices.markets')}</h2>
        <RegionSelect places={places} />
      </div>
      {index.length >= 2 ? (
        <>
          <ul class="index-list" aria-label={t('prices.markets')}>
            {index.map((i) => {
              const d = i.index - 100;
              return (
                <li key={i.chain} class="index-row">
                  <a class="index-name" href={hrefChain(i.chain)}>
                    {names.get(i.chain) ?? i.chain}
                  </a>
                  <span class="index-track" aria-hidden="true">
                    <span class={`index-bar ${d > 0 ? 'is-up' : 'is-down'}`} style={{ width: `${(Math.abs(d) / max) * 50}%`, [d > 0 ? 'left' : 'right']: '50%' }} />
                  </span>
                  <span class="index-value">
                    {d === 0 ? t('prices.average') : t(d > 0 ? 'prices.pctDearer' : 'prices.pctCheaper', { n: Math.abs(d) })}
                    <span class="muted small"> · {tn('prices.basedOn', i.n)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p class="muted small">{t('prices.indexHint')}</p>
        </>
      ) : (
        <p class="muted">{t('prices.indexEmpty')}</p>
      )}
    </section>
  );
}

/** How prices of the same products moved month by month: all shops and the chains with the most data. */
function Trends() {
  const all = prices.value;
  const currency = mainCurrency(all);
  const places = usePlaces();
  const region = places.find(([k]) => k === priceRegion.value)?.[1];
  const [span, setSpan] = useState(12);
  const months = monthsUpTo(today(), span);
  const names = chainNames(stores.value);
  const { overall, chains } = useMemo(() => {
    const base = { currency, months, ...(region ? { region } : {}) };
    const overall = priceTrends(all, storeById.value, { ...base, groupOf: () => 'all' }).get('all');
    const by = priceTrends(all, storeById.value, { ...base, groupOf: (s) => chainKey(s.chain) });
    const chains = [...by]
      .map(([chain, points]) => ({ chain, points, n: points.reduce((a, p) => a + p.n, 0) }))
      .filter((c) => c.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, 5);
    return { overall, chains };
  }, [all, storeById.value, currency, span, priceRegion.value]);
  const change = trendChange(overall);
  const allChains = [...names.keys()];
  const series: TrendSeries[] = [
    ...(overall ? [{ key: 'all', name: t('trends.allShops'), slot: 0, points: overall }] : []),
    ...chains.map((c) => ({ key: c.chain, name: names.get(c.chain) ?? c.chain, slot: chainSlot(c.chain, allChains), points: c.points })).sort((a, b) => a.name.localeCompare(b.name)),
  ];
  return (
    <section class="detail-section price-trends">
      <div class="section-head">
        <h2>{t('trends.title')}</h2>
        <div class="trend-controls">
          <RegionSelect places={places} />
          <label class="select">
            <span class="visually-hidden">{t('trends.period')}</span>
            <select value={span} onChange={(e) => setSpan(Number(e.currentTarget.value))}>
              {[6, 12, 24].map((m) => (
                <option key={m} value={m}>
                  {t('trends.months', { n: m })}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {change === null || !overall ? (
        <p class="muted">{t('trends.notYet')}</p>
      ) : (
        <>
          <p class="trend-hero">
            <strong class={change > 0.005 ? 'is-up' : change < -0.005 ? 'is-down' : ''}>{pctText(change)}</strong>{' '}
            <span>{t('trends.since', { what: t('trends.allShops'), month: monthText(overall[0].month) })}</span>
          </p>
          <TrendChart series={series} months={months.slice(months.indexOf(overall[0].month))} label={t('trends.chartLabel', { what: t('trends.allShops') })} />
          <TrendTable series={series} />
          <p class="muted small">{t('trends.hint')}</p>
        </>
      )}
    </section>
  );
}
