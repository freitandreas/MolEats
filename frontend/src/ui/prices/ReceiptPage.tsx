import { useEffect, useState } from 'preact/hooks';
import { kitchen, removeReceipt } from '../../data/kitchen';
import { priceById, prices, priceSync, productById, storeById, stores, syncPrices, writePrices } from '../../data/prices';
import { me } from '../../data/session';
import { addDays, isoDay } from '../../domain/kitchen';
import { chainKey, chainNames, changeOf, latestByChain, previousAt, regularUnit, type PriceRow, type Product } from '../../domain/prices';
import { errorText } from '../../errors';
import { formatDay, t, tn } from '../../i18n';
import { PageTop } from '../account/ProfilePage';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { go } from '../router';
import { ChangeBadge, money, productSub, productTitle, qtyText, storeText, unitText } from './format';
import { hrefStore } from './PlacesPages';
import { hrefProduct } from './PricesPage';

/** Lower price elsewhere worth mentioning (at least 3 %). */
const ELSEWHERE_MIN = 0.03;

export function ReceiptPage({ id }: { id: string }) {
  const r = kitchen.value.receipts[id];
  useEffect(() => {
    if (me.value) void syncPrices();
  }, [!!me.value]);
  const [busy, setBusy] = useState(false);
  if (!r || r.del) {
    return (
      <div class="detail page">
        <PageTop fallback="#/recipes/prices" />
        <p class="muted">{t('receipt.notFound')}</p>
      </div>
    );
  }
  const ids = Array.from({ length: r.n }, (_, i) => `q${id}-${i}`);
  const own = new Set(ids);
  const rows = ids.map((x) => priceById.value.get(x)).filter((x): x is PriceRow => !!x && !x.deleted);
  const store = storeById.value.get(r.store);
  const chain = store ? chainKey(store.chain) : '';
  const currency = store?.currency ?? r.currency ?? 'EUR';
  const loading = priceSync.value.state === 'loading' && !rows.length;
  const since = addDays(isoDay(new Date()), -120);

  const lines = rows.map((row) => {
    const product = productById.value.get(row.productId);
    const prev = product ? previousAt(prices.value, storeById.value, product.id, chain, row.date, own) : undefined;
    const change = prev ? changeOf(prev, row) : 0;
    // cheaper at another chain (same product, by the regular unit price)
    const other = product
      ? latestByChain(prices.value, storeById.value, product.id, since).find(
          (x) => x.chain !== chain && x.row.currency === row.currency && regularUnit(x.row) < regularUnit(row) * (1 - ELSEWHERE_MIN),
        )
      : undefined;
    return { row, product, prev, change, other };
  });
  const dearer = lines.filter((l) => l.prev && l.change >= 0.01).length;
  const cheaper = lines.filter((l) => l.prev && l.change <= -0.01).length;
  const names = chainNames(stores.value);

  async function remove(withPrices: boolean) {
    if (!confirm(t(withPrices ? 'receipt.deleteConfirm' : 'receipt.forgetConfirm'))) return;
    if (withPrices && rows.length) {
      setBusy(true);
      try {
        await writePrices('price.delete', { ids: rows.map((x) => x.id) });
      } catch (e) {
        setBusy(false);
        return showNotice(errorText(e), 'error');
      }
      setBusy(false);
    }
    removeReceipt(id);
    showNotice(t(withPrices ? 'receipt.deleted' : 'receipt.forgotten'));
    go('#/recipes/prices');
  }

  return (
    <div class="detail page receipt-view">
      <PageTop fallback="#/recipes/prices" />
      <h1>{store ? <a href={hrefStore(store.id)}>{store.chain}</a> : t('prices.unknownStore')}</h1>
      <p class="muted">
        {[store && storeText(store).replace(`${store.chain} · `, ''), formatDay(new Date(r.date), true)].filter(Boolean).join(' · ')}
      </p>
      <div class="receipt-summary">
        <span>
          {r.shelf ? t('prices.shelfPrices', { n: r.n }) : tn('prices.lines', r.n)}
          {r.total ? (
            <>
              {' · '}
              <strong>{money(r.total, currency)}</strong>
            </>
          ) : null}
        </span>
        {dearer > 0 && (
          <span class="change-badge is-up">
            <span aria-hidden="true">↑</span> {tn('receipt.nDearer', dearer)}
          </span>
        )}
        {cheaper > 0 && (
          <span class="change-badge is-down">
            <span aria-hidden="true">↓</span> {tn('receipt.nCheaper', cheaper)}
          </span>
        )}
      </div>

      {!me.value ? (
        <p class="muted">{t('prices.signIn')}</p>
      ) : loading ? (
        <p class="muted">{t('common.loading')}</p>
      ) : !rows.length ? (
        <p class="muted">{t('receipt.noRows')}</p>
      ) : (
        <ul class="price-list receipt-rows">
          {lines.map(({ row, product, prev, change, other }) => (
            <ReceiptRow key={row.id} row={row} product={product} prev={prev} change={change} other={other && { chain: names.get(other.chain) ?? other.chain, row: other.row }} />
          ))}
        </ul>
      )}

      <div class="form-actions start receipt-actions">
        <button type="button" class="btn danger" disabled={busy} onClick={() => void remove(true)}>
          <Icon name="trash" size={16} /> {busy ? t('common.saving') : t('receipt.delete')}
        </button>
        <button type="button" class="link-btn" disabled={busy} onClick={() => void remove(false)}>
          {t('receipt.forget')}
        </button>
      </div>
      <p class="muted small">{t('receipt.deleteHint')}</p>
    </div>
  );
}

function ReceiptRow(props: { row: PriceRow; product?: Product; prev?: PriceRow; change: number; other?: { chain: string; row: PriceRow } }) {
  const { row, product: p, prev, change, other } = props;
  const total = Math.round(row.price * row.qty * 100) / 100;
  const body = (
    <>
      <span class="price-row-main">
        <strong>{p ? productTitle(p) : '?'}</strong>
        <span class="muted small">
          {[p && productSub(p), row.qty !== 1 || p?.loose ? qtyText(row, p?.loose) : ''].filter(Boolean).join(' · ')}
          {row.regular ? ` · ${t('receipt.offer', { price: money(row.regular, row.currency) })}` : ''}
        </span>
        {prev && Math.abs(change) >= 0.01 && (
          <span class="small">
            <ChangeBadge change={change} /> <span class="muted">{t('receipt.since', { price: money(prev.regular ?? prev.price, prev.currency), date: formatDay(new Date(prev.date)) })}</span>
          </span>
        )}
        {other && (
          <span class="small price-elsewhere">
            {t('receipt.cheaperAt', { chain: other.chain, price: unitText(regularUnit(other.row), other.row.per, other.row.currency) })}
          </span>
        )}
      </span>
      <span class="price-row-value">
        <strong>{money(total, row.currency)}</strong>
        {row.per !== 'pack' && <span class="muted small">{unitText(row.unitPrice, row.per, row.currency)}</span>}
      </span>
    </>
  );
  return <li>{p ? <a class="price-row" href={hrefProduct(p.id)}>{body}</a> : <div class="price-row">{body}</div>}</li>;
}
