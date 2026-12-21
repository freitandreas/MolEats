import { useEffect, useMemo, useState } from 'preact/hooks';
import { allFoods, foodById, loadCatalog } from '../../data/foods';
import { addReceipt } from '../../data/kitchen';
import { prices, products, storeById, stores, syncPrices, writePrices } from '../../data/prices';
import { me, requireSignIn } from '../../data/session';
import { newClientId } from '../../data/write';
import { AISLES, aisleOfGroup, type Aisle } from '../../domain/aisles';
import { addDays, isoDay } from '../../domain/kitchen';
import { bestFood } from '../../domain/nutrition';
import {
  chainKey,
  chainNames,
  changeOf,
  findProduct,
  findStore,
  previousAt,
  searchProducts,
  type Product,
  type ProductUnit,
  type Store,
  type StoreDraft,
} from '../../domain/prices';
import { parseNumber, parseReceiptAnswer, receiptSum, type ReceiptImport, type ReceiptLine } from '../../domain/receiptImport';
import { errorText } from '../../errors';
import { formatDay, formatDecimal, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { CopyButton, ShareButton } from '../copy';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { go } from '../router';
import { PageTop } from '../account/ProfilePage';
import { ChangeBadge, money, packText, productSub, productTitle, storeText } from './format';
import { hrefReceipt } from './PricesPage';
import { receiptFixPrompt, receiptPrompt } from './receiptPrompt';

/* ---------- the draft (kept on the device while the member switches to the assistant and back) ---------- */

interface DraftLine extends ReceiptLine {
  key: string;
  on: boolean;
  /** undefined: the product the app recognises (if any); 'new': a new product; else the chosen known product. */
  link?: string;
  food?: string;
}

interface Draft {
  source: 'receipt' | 'shelf';
  /** undefined: the store the app recognises (if any); 'new': a new store; else the chosen known store. */
  storeId?: string;
  store: StoreDraft;
  currency: string;
  date: string;
  total?: number;
  lines: DraftLine[];
  skipped: ReceiptImport['skipped'];
  notices: ReceiptImport['notices'];
}

const DRAFT_KEY = 'moleats.receiptDraft';
const today = () => isoDay(new Date());
const lineKey = () => Math.random().toString(36).slice(2, 10);
const emptyLine = (): DraftLine => ({ key: lineKey(), on: true, name: {}, qty: 1, price: 0 });

const shelfDraft = (): Draft => ({ source: 'shelf', store: { chain: '' }, currency: 'EUR', date: today(), lines: [emptyLine()], skipped: [], notices: [] });

/** The unsaved receipt (or shelf prices), one per kind: kept while the member switches to the assistant and back. */
function loadDraft(source: Draft['source']): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(`${DRAFT_KEY}.${source}`) ?? 'null') as Draft | null;
    return d && d.source === source && Array.isArray(d.lines) && Array.isArray(d.skipped) ? d : null;
  } catch {
    return null;
  }
}

function saveDraft(source: Draft['source'], d: Draft | null) {
  try {
    if (d) localStorage.setItem(`${DRAFT_KEY}.${source}`, JSON.stringify(d));
    else localStorage.removeItem(`${DRAFT_KEY}.${source}`);
  } catch {
    /* memory only */
  }
}

/** Currency for a country (EUR unless known otherwise). */
const CURRENCY: Record<string, string> = { CH: 'CHF', LI: 'CHF', GB: 'GBP', CZ: 'CZK', HU: 'HUF', PL: 'PLN', SE: 'SEK', DK: 'DKK', NO: 'NOK', US: 'USD', JP: 'JPY' };
const currencyOf = (country?: string) => (country && CURRENCY[country]) || 'EUR';

/* ---------- resolving a draft against the known stores, products and foods ---------- */

interface Resolved {
  store: Store | null;
  chain: string;
  lines: (DraftLine & { product: Product | null; previous?: { change: number; price: number; date: string } })[];
}

function resolve(d: Draft): Resolved {
  const store = d.storeId === 'new' ? null : d.storeId ? (storeById.value.get(d.storeId) ?? null) : (findStore(d.store, stores.value) ?? null);
  const chain = chainKey(store?.chain ?? d.store.chain ?? '');
  const lines = d.lines.map((l) => {
    const product = l.link === 'new' ? null : l.link ? (products.value.find((p) => p.id === l.link) ?? null) : (findProduct(l, products.value, chain)?.product ?? null);
    let previous;
    if (product && l.price > 0) {
      const prev = previousAt(prices.value, storeById.value, product.id, chain, d.date);
      if (prev) previous = { change: changeOf(prev, l), price: prev.regular ?? prev.price, date: prev.date };
    }
    return { ...l, product, previous };
  });
  return { store, chain, lines };
}

/** The draft from an assistant's answer: foods matched by their English name, aisles from the food. */
function draftFromImport(r: ReceiptImport): Draft {
  const store = r.store ?? { chain: '' };
  return {
    source: 'receipt',
    store,
    currency: r.currency ?? currencyOf(store.country),
    date: r.date ?? today(),
    ...(r.total ? { total: r.total } : {}),
    lines: r.lines.map((l) => {
      const food = l.generic || l.name.en ? bestFood([l.generic, l.name.en, l.name.de], allFoods.value) : undefined;
      return { ...l, key: lineKey(), on: true, ...(food ? { food: food.id } : {}), aisle: l.aisle ?? (food ? aisleOfGroup(food.group) : undefined) };
    }),
    skipped: r.skipped,
    notices: r.notices,
  };
}

/* ---------- page ---------- */

export function ReceiptNewPage({ source }: { source: 'receipt' | 'shelf' }) {
  const [draft, setDraftState] = useState<Draft | null>(() => loadDraft(source) ?? (source === 'shelf' ? shelfDraft() : null));
  const setDraft = (d: Draft | null) => {
    setDraftState(d);
    saveDraft(source, d);
  };
  useEffect(() => {
    void syncPrices();
    void loadCatalog().catch(() => {});
  }, []);

  return (
    <div class="detail page receipt-page">
      <PageTop fallback="#/recipes/prices" />
      <h1>{t(source === 'shelf' ? 'prices.addShelf' : 'prices.addReceipt')}</h1>
      {!me.value ? (
        <div class="prices-signin">
          <p>{t('prices.signIn')}</p>
          <button type="button" class="btn btn-primary" onClick={() => requireSignIn('signin.reason.prices')}>
            {t('account.signIn')}
          </button>
        </div>
      ) : draft ? (
        <Editor draft={draft} setDraft={setDraft} />
      ) : (
        <ImportSteps onDraft={setDraft} />
      )}
    </div>
  );
}

function ImportSteps({ onDraft }: { onDraft: (d: Draft) => void }) {
  const [answer, setAnswer] = useState(() => sessionStorage.getItem(DRAFT_KEY + '.answer') ?? '');
  const [problem, setProblem] = useState<ReceiptImport | null>(null);
  const change = (v: string) => {
    setAnswer(v);
    try {
      sessionStorage.setItem(DRAFT_KEY + '.answer', v);
    } catch {
      /* memory only */
    }
  };
  async function read() {
    await loadCatalog().catch(() => {});
    const r = parseReceiptAnswer(answer, today());
    if (r.problem) return setProblem(r);
    if (!r.lines.length) return setProblem({ ...r, problem: 'no_data' });
    sessionStorage.removeItem(DRAFT_KEY + '.answer');
    onDraft(draftFromImport(r));
  }
  const canPaste = typeof navigator.clipboard?.readText === 'function';
  return (
    <>
      <p class="muted">{t('receipt.intro')}</p>
      <ol class="import-steps">
        <li>
          <strong>{t('receipt.step.copy')}</strong>
          <div class="form-actions start">
            <CopyButton text={receiptPrompt()} label={t('menu.copyPrompt')} primary />
            <ShareButton text={receiptPrompt()} photos />
          </div>
          <details class="prompt-preview">
            <summary>{t('menu.showPrompt')}</summary>
            <textarea readOnly rows={10} value={receiptPrompt()} onFocus={(e) => e.currentTarget.select()} />
          </details>
        </li>
        <li>
          <strong>{t('receipt.step.ask')}</strong>
          <p class="muted small">{t('receipt.step.askHint')}</p>
        </li>
        <li>
          <strong>{t('receipt.step.paste')}</strong>
          <div class="answer-box">
            <textarea rows={6} value={answer} placeholder={t('menu.answerPlaceholder')} spellcheck={false} autoComplete="off" aria-label={t('receipt.step.paste')} onInput={(e) => change(e.currentTarget.value)} />
            <div class="form-actions start">
              {canPaste && (
                <button
                  type="button"
                  class="btn"
                  onClick={() =>
                    void navigator.clipboard.readText().then(
                      (s) => s.trim() && change(s),
                      () => showNotice(t('menu.pasteFailed'), 'error'),
                    )
                  }
                >
                  <Icon name="paste" /> {t('menu.paste')}
                </button>
              )}
              <button type="button" class="btn btn-primary" disabled={!answer.trim()} onClick={() => void read()}>
                {t('menu.read')}
              </button>
            </div>
          </div>
          {problem && (
            <div class="form-error problem-box" role="alert">
              <p>{t(`receipt.problem.${problem.problem ?? 'no_data'}` as MessageKey, { type: problem.otherType ?? '?' })}</p>
              {(problem.problem === 'no_data' || problem.problem === 'wrong_type') && <CopyButton text={receiptFixPrompt()} label={t('menu.copyFix')} />}
            </div>
          )}
        </li>
      </ol>
    </>
  );
}

/* ---------- review and edit ---------- */

function Editor({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft | null) => void }) {
  const r = resolve(draft);
  const [open, setOpen] = useState<string | null>(draft.source === 'shelf' && draft.lines.length === 1 && !draft.lines[0].price ? draft.lines[0].key : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (change: Partial<Draft>) => setDraft({ ...draft, ...change });
  const setLine = (key: string, change: Partial<DraftLine>) => set({ lines: draft.lines.map((l) => (l.key === key ? { ...l, ...change } : l)) });

  const on = r.lines.filter((l) => l.on);
  const sum = receiptSum(on);
  const store = r.store;
  const newStore = !store;
  const s = draft.store;
  const minDay = addDays(today(), -400);
  const problems: string[] = [];
  if (newStore && (!s.chain?.trim() || !s.city?.trim())) problems.push(t('receipt.needStore'));
  if (newStore && !/^[A-Z]{2}$/.test(s.country ?? '')) problems.push(t('receipt.needCountry'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || draft.date > today() || draft.date < minDay) problems.push(t('receipt.needDate'));
  if (!on.length) problems.push(t('receipt.needLines'));
  if (on.some((l) => !(l.price > 0) || !(l.qty > 0) || (!l.product && !l.name.de?.trim() && !l.name.en?.trim()))) problems.push(t('receipt.needPrices'));
  const dearer = on.filter((l) => l.previous && l.previous.change >= 0.01).length;

  async function save() {
    setBusy(true);
    setError('');
    const clientId = newClientId();
    const id = clientId.slice(0, 16);
    const storeArg = store
      ? { id: store.id }
      : {
          chain: s.chain.trim(),
          ...(s.branch?.trim() ? { branch: s.branch.trim() } : {}),
          ...(s.address?.trim() ? { address: s.address.trim() } : {}),
          ...(s.postcode?.trim() ? { postcode: s.postcode.trim() } : {}),
          city: (s.city ?? '').trim(),
          country: s.country,
          currency: draft.currency,
        };
    const items = on.map((l) => ({
      product: l.product
        ? { id: l.product.id }
        : {
            name: { ...(l.name.de?.trim() ? { de: l.name.de.trim() } : {}), ...(l.name.en?.trim() ? { en: l.name.en.trim() } : {}) },
            ...(l.brand?.trim() ? { brand: l.brand.trim() } : {}),
            ...(l.loose ? { loose: true } : l.size && l.unit ? { size: l.size, unit: l.unit } : {}),
            ...(l.food ? { food: l.food } : {}),
            ...(l.aisle ? { aisle: l.aisle } : {}),
          },
      ...(l.text ? { text: l.text } : {}),
      price: l.price,
      qty: l.qty,
      ...(l.regular && l.regular > l.price ? { regular: l.regular } : {}),
    }));
    try {
      const res = await writePrices<{ rev: number; epoch: string; tables: Record<string, never[]>; ids: string[]; storeId?: string }>('price.submit', {
        clientId,
        source: draft.source,
        date: draft.date,
        store: storeArg,
        items,
      });
      if (!res.storeId) await syncPrices(); // a retried request: the rows come with the sync
      addReceipt({
        id,
        date: draft.date,
        store: res.storeId ?? store?.id ?? `st${id}`,
        n: items.length,
        total: draft.total ?? sum,
        currency: store?.currency ?? draft.currency,
        ...(draft.source === 'shelf' ? { shelf: true as const } : {}),
      });
      setDraft(null);
      showNotice(tn('receipt.saved', items.length));
      go(hrefReceipt(id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="receipt-editor">
      <section class="detail-section receipt-store">
        <h2>{t('receipt.store')}</h2>
        {store ? (
          <p class="receipt-known">
            <Icon name="check" size={16} /> <strong>{storeText(store)}</strong>{' '}
            <button type="button" class="link-btn" onClick={() => set({ storeId: 'new' })}>
              {t('receipt.otherStore')}
            </button>
          </p>
        ) : (
          <StoreFields draft={draft} set={set} />
        )}
        <div class="receipt-when">
          <label class="field">
            <span>{t('receipt.date')}</span>
            <input type="date" value={draft.date} min={minDay} max={today()} onInput={(e) => set({ date: e.currentTarget.value })} />
          </label>
          {draft.total ? (
            <p class="receipt-total">
              {t('receipt.total')} <strong>{money(draft.total, store?.currency ?? draft.currency)}</strong>
            </p>
          ) : null}
        </div>
      </section>

      <section class="detail-section">
        <div class="section-head">
          <h2>{draft.source === 'shelf' ? t('receipt.prices') : t('receipt.lines', { n: on.length, total: draft.lines.length })}</h2>
          {dearer > 0 && <span class="muted small">{tn('receipt.dearerN', dearer)}</span>}
        </div>
        <ul class="receipt-lines">
          {r.lines.map((l) => (
            <LineRow
              key={l.key}
              line={l}
              currency={store?.currency ?? draft.currency}
              open={open === l.key}
              onToggleOpen={() => setOpen(open === l.key ? null : l.key)}
              onChange={(c) => setLine(l.key, c)}
              onRemove={() => set({ lines: draft.lines.filter((x) => x.key !== l.key) })}
              chain={r.chain}
            />
          ))}
        </ul>
        <button
          type="button"
          class="btn btn-sm"
          onClick={() => {
            const l = emptyLine();
            set({ lines: [...draft.lines, l] });
            setOpen(l.key);
          }}
        >
          <Icon name="plus" size={16} /> {t('receipt.addLine')}
        </button>
        {draft.source === 'receipt' && (
          <p class={`receipt-sum${draft.total && Math.abs(sum + skippedSum(draft) - draft.total) > 0.05 ? ' is-off' : ''}`}>
            {t('receipt.sum', { sum: money(sum, store?.currency ?? draft.currency) })}
            {draft.total && Math.abs(sum + skippedSum(draft) - draft.total) > 0.05 ? ` · ${t('receipt.sumOff')}` : ''}
          </p>
        )}
        {draft.skipped.length > 0 && (
          <p class="muted small">
            {t('receipt.skipped')} {draft.skipped.map((x) => `${x.text}${x.amount != null ? ` (${money(x.amount, draft.currency)})` : ''}`).join(', ')}
          </p>
        )}
        {draft.notices.some((n) => n.code === 'no_price') && <p class="muted small">{t('receipt.noPrice')}</p>}
      </section>

      {error && <p class="form-error">{error}</p>}
      {problems.length > 0 && (
        <ul class="receipt-problems muted small">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <p class="muted small">{t('receipt.shareNote')}</p>
      <div class="form-actions">
        <button
          type="button"
          class="btn"
          onClick={() => {
            if (confirm(t('receipt.discardConfirm'))) {
              setDraft(null);
              go('#/recipes/prices');
            }
          }}
        >
          {t('common.cancel')}
        </button>
        <button type="button" class="btn btn-primary" disabled={busy || problems.length > 0} onClick={() => void save()}>
          {busy ? t('common.saving') : t('receipt.save')}
        </button>
      </div>
    </div>
  );
}

const skippedSum = (d: Draft) => d.skipped.reduce((s, x) => s + (x.amount ?? 0), 0);

function StoreFields({ draft, set }: { draft: Draft; set: (c: Partial<Draft>) => void }) {
  const s = draft.store;
  const known = stores.value.filter((x) => !x.deleted).sort((a, b) => storeText(a).localeCompare(storeText(b)));
  const chains = [...chainNames(stores.value).values()].sort();
  const setStore = (c: Partial<StoreDraft>) => set({ store: { ...s, ...c }, ...(c.country ? { currency: currencyOf(c.country) } : {}) });
  return (
    <div class="store-fields">
      {known.length > 0 && (
        <label class="select field-inline">
          <span>{t('receipt.knownStore')}</span>
          <select value="" onChange={(e) => e.currentTarget.value && set({ storeId: e.currentTarget.value })}>
            <option value="">{t('receipt.pickStore')}</option>
            {known.map((x) => (
              <option key={x.id} value={x.id}>
                {storeText(x)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div class="field-row">
        <label class="field">
          <span>{t('receipt.chain')}</span>
          <input type="text" value={s.chain} maxLength={40} list="chain-names" placeholder="BILLA, SPAR, HOFER…" onInput={(e) => setStore({ chain: e.currentTarget.value })} />
          <datalist id="chain-names">
            {chains.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label class="field">
          <span>{t('receipt.branch')}</span>
          <input type="text" value={s.branch ?? ''} maxLength={80} onInput={(e) => setStore({ branch: e.currentTarget.value })} />
        </label>
      </div>
      <label class="field">
        <span>{t('receipt.address')}</span>
        <input type="text" value={s.address ?? ''} maxLength={120} autoComplete="off" onInput={(e) => setStore({ address: e.currentTarget.value })} />
      </label>
      <div class="field-row store-place">
        <label class="field small-field">
          <span>{t('receipt.postcode')}</span>
          <input type="text" value={s.postcode ?? ''} maxLength={12} inputMode="numeric" onInput={(e) => setStore({ postcode: e.currentTarget.value })} />
        </label>
        <label class="field">
          <span>{t('receipt.city')}</span>
          <input type="text" value={s.city ?? ''} maxLength={60} onInput={(e) => setStore({ city: e.currentTarget.value })} />
        </label>
        <label class="field small-field">
          <span>{t('receipt.country')}</span>
          <input
            type="text"
            value={s.country ?? ''}
            maxLength={2}
            placeholder="AT"
            autoCapitalize="characters"
            onInput={(e) => setStore({ country: e.currentTarget.value.toUpperCase() })}
          />
        </label>
      </div>
    </div>
  );
}

const UNIT_CHOICES: (ProductUnit | 'loose')[] = ['g', 'ml', 'piece', 'loose'];

function LineRow(props: {
  line: Resolved['lines'][number];
  currency: string;
  chain: string;
  open: boolean;
  onToggleOpen: () => void;
  onChange: (c: Partial<DraftLine>) => void;
  onRemove: () => void;
}) {
  const { line: l, currency } = props;
  const p = l.product;
  const title = p ? productTitle(p) : l.name.de || l.name.en || t('receipt.unnamed');
  const sub = p ? productSub(p) : [l.brand, packText(l)].filter(Boolean).join(' · ');
  const lineTotal = Math.round(l.price * l.qty * 100) / 100;
  return (
    <li class={`receipt-line${l.on ? '' : ' is-off'}${props.open ? ' is-open' : ''}`}>
      <div class="receipt-line-top">
        <input type="checkbox" checked={l.on} aria-label={t('receipt.include')} onChange={(e) => props.onChange({ on: e.currentTarget.checked })} />
        <button type="button" class="receipt-line-main" onClick={props.onToggleOpen} aria-expanded={props.open}>
          <span class="receipt-line-name">
            <strong>{title}</strong>
            {sub && <span class="muted small"> · {sub}</span>}
          </span>
          <span class="receipt-line-meta small">
            <span class={p ? 'tag-known' : 'tag-new'}>{t(p ? 'receipt.known' : 'receipt.new')}</span>
            {l.text && <span class="muted"> {l.text}</span>}
            {l.regular && l.regular > l.price && <span class="tag-offer"> {t('receipt.offer', { price: money(l.regular, currency) })}</span>}
          </span>
          {l.previous && Math.abs(l.previous.change) >= 0.01 && (
            <span class="receipt-line-change small">
              <ChangeBadge change={l.previous.change} />{' '}
              <span class="muted">{t('receipt.since', { price: money(l.previous.price, currency), date: formatDay(new Date(l.previous.date)) })}</span>
            </span>
          )}
        </button>
        <span class="receipt-line-amount">
          {l.qty !== 1 && (
            <span class="muted small">
              {l.loose ? `${l.qty} kg` : `${l.qty} ×`} {money(l.price, currency)}
            </span>
          )}
          <strong>{l.price > 0 ? money(lineTotal, currency) : '–'}</strong>
        </span>
      </div>
      {props.open && <LineEditor {...props} />}
    </li>
  );
}

function LineEditor({ line: l, onChange, onRemove, chain }: Parameters<typeof LineRow>[0]) {
  const [query, setQuery] = useState('');
  const hits = useMemo(() => (query.trim().length >= 2 ? searchProducts(query, products.value, 8) : []), [query, products.value]);
  const numberField = (label: string, value: number | undefined, change: (n: number | undefined) => void) => (
    <label class="field small-field">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        defaultValue={value ? formatDecimal(value, 3).replace(/\s/g, '') : ''}
        onInput={(e) => {
          const n = parseNumber(e.currentTarget.value);
          change(n !== null && n > 0 ? n : undefined);
        }}
      />
    </label>
  );
  const unitValue = l.loose ? 'loose' : (l.unit ?? '');
  const food = l.food ? foodById.value.get(l.food) : undefined;
  return (
    <div class="receipt-line-edit">
      <div class="field-row">
        {numberField(l.loose ? t('receipt.weight') : t('receipt.qty'), l.qty, (n) => onChange({ qty: n ?? 0 }))}
        {numberField(l.loose ? t('receipt.pricePerKg') : t('receipt.price'), l.price || undefined, (n) => onChange({ price: n ?? 0 }))}
        {numberField(t('receipt.regular'), l.regular, (n) => onChange({ regular: n }))}
      </div>
      {l.product ? (
        <p class="receipt-known small">
          {t('receipt.knownAs', { name: productTitle(l.product) })}{' '}
          <button type="button" class="link-btn" onClick={() => onChange({ link: 'new' })}>
            {t('receipt.notThis')}
          </button>
        </p>
      ) : (
        <>
          <div class="field-row">
            <label class="field">
              <span>{t('receipt.nameDe')}</span>
              <input type="text" value={l.name.de ?? ''} maxLength={80} onInput={(e) => onChange({ name: { ...l.name, de: e.currentTarget.value } })} />
            </label>
            <label class="field">
              <span>{t('receipt.nameEn')}</span>
              <input type="text" value={l.name.en ?? ''} maxLength={80} onInput={(e) => onChange({ name: { ...l.name, en: e.currentTarget.value } })} />
            </label>
          </div>
          <div class="field-row">
            <label class="field">
              <span>{t('receipt.brand')}</span>
              <input type="text" value={l.brand ?? ''} maxLength={40} onInput={(e) => onChange({ brand: e.currentTarget.value })} />
            </label>
            {!l.loose && numberField(t('receipt.size'), l.size, (n) => onChange({ size: n }))}
            <label class="select field small-field">
              <span>{t('receipt.unit')}</span>
              <select
                value={unitValue}
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  onChange(v === 'loose' ? { loose: true, size: undefined, unit: undefined } : { loose: undefined, unit: (v || undefined) as ProductUnit | undefined });
                }}
              >
                <option value="">–</option>
                {UNIT_CHOICES.map((u) => (
                  <option key={u} value={u}>
                    {u === 'loose' ? t('prices.loose') : t(`prices.unit.${u}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label class="select field-inline">
            <span>{t('receipt.aisle')}</span>
            <select value={l.aisle ?? ''} onChange={(e) => onChange({ aisle: (e.currentTarget.value || undefined) as Aisle | undefined })}>
              <option value="">–</option>
              {AISLES.map((a) => (
                <option key={a} value={a}>
                  {t(`aisle.${a}`)}
                </option>
              ))}
            </select>
          </label>
          {food && <p class="muted small">{t('receipt.food', { name: food.name.de && food.name.en ? `${food.name.en} / ${food.name.de}` : food.name.en })}</p>}
          <label class="field">
            <span>{t('receipt.sameAs')}</span>
            <input type="search" value={query} placeholder={t('prices.findHint')} autoComplete="off" onInput={(e) => setQuery(e.currentTarget.value)} />
          </label>
          {hits.length > 0 && (
            <div class="chips">
              {hits.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  class="chip chip-btn"
                  onClick={() => {
                    onChange({ link: p.id });
                    setQuery('');
                  }}
                >
                  {productTitle(p)}
                  {productSub(p) && <span class="muted"> · {productSub(p)}</span>}
                </button>
              ))}
            </div>
          )}
          {chain && l.text && <p class="muted small">{t('receipt.aliasNote')}</p>}
        </>
      )}
      <button type="button" class="link-btn danger" onClick={onRemove}>
        {t('receipt.removeLine')}
      </button>
    </div>
  );
}
