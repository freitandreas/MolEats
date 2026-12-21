import { useEffect, useMemo, useState } from 'preact/hooks';
import { CopyButton, ShareButton } from '../copy';
import { me, requireSignIn } from '../../data/session';
import { dataReady, placeInfoById } from '../../data/store';
import { checkTitles, type WikiPage } from '../../data/wiki';
import { newClientId, write } from '../../data/write';
import { COURSE_ORDER, dishKeys, dishPriceChange, formatPrice, menuPriceChanges, pickName } from '../../domain/dishes';
import { currencyCode } from '../../domain/geo';
import { DIET_LABELS } from '../../domain/labels';
import {
  appendAnswer,
  dishPictures,
  parseMenuAnswer,
  placePictures,
  parsePrice,
  RESTAURANT_FORMAT,
  toServerDish,
  type DishIssue,
  type ImportDish,
  type ImportNotice,
  type ImportResult,
} from '../../domain/menuImport';
import { factChanges, type FactChange } from '../../domain/placeImport';
import type { PlaceInfo } from '../../domain/places';
import { errorText } from '../../errors';
import { label, lang, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { DIETS, type Course, type Diet, type DietFlag } from '../../types';
import { Icon } from '../icons';
import { showNotice } from '../notice';
import { fieldLabel, valueText } from '../place/History';
import { ChangeBadge } from '../change';
import { DIET_MARK, changesText } from '../place/Menu';
import { back, hrefPlace, replaceRoute } from '../router';
import { continuePrompt, fixPrompt, menuPrompt, restaurantPrompt, type MenuMethod } from './menuPrompt';
import { importPictures } from './pictures';
import { PageTop } from './PlaceEditor';

/**
 * Import with an AI assistant: copy a prompt, paste the answer, check it, save.
 * - scope "menu": only the menu (from photos or the web) and pictures of its dishes;
 * - scope "place": the whole restaurant: facts, menu, and pictures from the web.
 * The work in progress stays on the device (members switch to the assistant app and back, and
 * phones may reload the page meanwhile).
 */
export type ImportScope = 'menu' | 'place';

export interface ImportDraft {
  v: 1;
  method: MenuMethod;
  stage: 'prompt' | 'review';
  answer: string;
  result: ImportResult | null;
  /** One id per import: a repeated save after a lost answer is not stored twice. */
  clientId: string;
  /** Opened right after adding the place: saving goes on to the place page. */
  fromAdd?: boolean;
  /** Scope "place": the facts the member takes over. */
  picked?: string[];
}

const draftKey = (scope: ImportScope, placeId: string) => (scope === 'place' ? `moleats.placeImport.${placeId}` : `moleats.menuDraft.${placeId}`);
function loadDraft(scope: ImportScope, placeId: string): ImportDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(scope, placeId)) ?? 'null') as ImportDraft | null;
    if (!d || d.v !== 1 || (d.method !== 'photo' && d.method !== 'web')) return null;
    if (d.result) d.result = { ...d.result, pictures: d.result.pictures ?? [], kind: d.result.kind ?? 'menu' }; // drafts from before pictures
    return d;
  } catch {
    return null;
  }
}
export function storeImportDraft(scope: ImportScope, placeId: string, d: ImportDraft | null) {
  try {
    if (d) localStorage.setItem(draftKey(scope, placeId), JSON.stringify(d));
    else localStorage.removeItem(draftKey(scope, placeId));
  } catch {
    /* storage full or blocked: the draft lives only in memory */
  }
}

const newDraft = (method: MenuMethod): ImportDraft => ({ v: 1, method, stage: 'prompt', answer: '', result: null, clientId: newClientId() });

export function MenuImportPage({ id, scope }: { id: string; scope: ImportScope }) {
  const m = me.value;
  useEffect(() => {
    if (!m) requireSignIn('signin.reason.menu');
  }, [!m]);
  const info = placeInfoById.value.get(id);
  if (!m || !info) {
    return (
      <div class="detail page">
        <PageTop title={scope === 'place' ? t('import.title') : t('menu.importTitle')} fallback={hrefPlace(id)} />
        <p class="muted">{!m ? t('editor.signInFirst') : dataReady.value ? t('place.notFound') : t('common.loading')}</p>
      </div>
    );
  }
  return <MenuImport key={`${scope}:${id}`} info={info} scope={scope} />;
}

function MenuImport({ info, scope }: { info: PlaceInfo; scope: ImportScope }) {
  const p = info.place;
  const [draft, setDraftState] = useState<ImportDraft | null>(() => loadDraft(scope, p.id) ?? (scope === 'place' ? newDraft('web') : null));
  const setDraft = (d: ImportDraft | null) => {
    setDraftState(d);
    storeImportDraft(scope, p.id, d);
  };
  const updating = !!info.menu;
  const title = scope === 'place' ? t('import.title') : updating ? t('menu.updateTitle') : t('menu.importTitle');

  return (
    <div class="detail page editor menu-import">
      <PageTop title={title} fallback={hrefPlace(p.id)} />
      <p class="menu-import-place">{p.name}</p>
      {scope === 'place' && draft?.stage !== 'review' && <p>{t('import.intro')}</p>}
      {!draft ? (
        <ChooseMethod
          updating={updating}
          onPick={(method) => setDraft({ v: 1, method, stage: 'prompt', answer: '', result: null, clientId: newClientId() })}
        />
      ) : draft.stage === 'prompt' || !draft.result ? (
        <PromptStep info={info} scope={scope} draft={draft} setDraft={setDraft} />
      ) : (
        <ReviewStep info={info} scope={scope} draft={draft} result={draft.result} setDraft={setDraft} />
      )}
    </div>
  );
}

/* ---------- step 1 ---------- */

function ChooseMethod({ onPick, updating }: { onPick: (m: MenuMethod) => void; updating: boolean }) {
  return (
    <>
      <p>{t('menu.intro')}</p>
      <div class="method-choices">
        <button type="button" class="method-choice" onClick={() => onPick('photo')}>
          <Icon name="camera" size={24} />
          <strong>{t('menu.fromPhotos')}</strong>
          <span class="muted small">{t('menu.fromPhotosHint')}</span>
        </button>
        <button type="button" class="method-choice" onClick={() => onPick('web')}>
          <Icon name="globe" size={24} />
          <strong>{t('menu.online')}</strong>
          <span class="muted small">{t('menu.onlineHint')}</span>
        </button>
      </div>
      <p class="muted small">{t('menu.privacy')}</p>
      {updating && <p class="muted small">{t('menu.replaceHint')}</p>}
    </>
  );
}

/* ---------- step 2 ---------- */

function PromptStep({ info, scope, draft, setDraft }: { info: PlaceInfo; scope: ImportScope; draft: ImportDraft; setDraft: (d: ImportDraft | null) => void }) {
  const prompt = useMemo(
    () => (scope === 'place' ? restaurantPrompt(info.place, info.country) : menuPrompt(draft.method, info.place, info.country)),
    [scope, draft.method, info.place, info.country],
  );
  const [problem, setProblem] = useState<ImportResult | null>(null);
  const currency = currencyCode(info.country);

  function read() {
    const r = parseMenuAnswer(draft.answer, currency);
    if (r.problem) return setProblem(r);
    setProblem(null);
    const picked = scope === 'place' && r.place ? factChanges(info.place, r.place).filter((c) => c.on).map((c) => c.field) : undefined;
    setDraft({ ...draft, stage: 'review', result: r, answer: '', picked });
  }
  const ask = scope === 'place' ? 'import' : draft.method === 'photo' ? 'menu.step.askPhoto' : 'menu.step.askWeb';

  return (
    <>
      <ol class="import-steps">
        <li>
          <strong>{t('menu.step.copy')}</strong>
          <div class="form-actions start">
            <CopyButton text={prompt} label={t('menu.copyPrompt')} primary />
            <ShareButton text={prompt} photos={scope !== 'place' && draft.method === 'photo'} />
          </div>
          <details class="prompt-preview">
            <summary>{t('menu.showPrompt')}</summary>
            <textarea readOnly rows={10} value={prompt} onFocus={(e) => e.currentTarget.select()} />
          </details>
        </li>
        <li>
          <strong>{ask === 'import' ? t('import.step.ask') : t(ask)}</strong>
          <p class="muted small">{ask === 'import' ? t('import.step.askHint') : t(`${ask}Hint` as MessageKey)}</p>
        </li>
        <li>
          <strong>{t('menu.step.paste')}</strong>
          <AnswerBox value={draft.answer} onChange={(answer) => setDraft({ ...draft, answer })} onRead={read} />
          {problem && (
            <ProblemBox
              result={problem}
              method={scope === 'place' ? 'photo' : draft.method}
              format={scope === 'place' ? RESTAURANT_FORMAT : undefined}
              onUsePhotos={() => {
                setProblem(null);
                setDraft({ ...draft, method: 'photo', answer: '' });
              }}
            />
          )}
        </li>
      </ol>
      {scope === 'menu' && (
        <button type="button" class="link-btn" onClick={() => setDraft(null)}>
          {t('menu.otherMethod')}
        </button>
      )}
    </>
  );
}

export function AnswerBox(props: { value: string; onChange: (v: string) => void; onRead: () => void; placeholder?: string; readLabel?: string }) {
  const canPaste = typeof navigator.clipboard?.readText === 'function';
  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) props.onChange(text);
    } catch {
      showNotice(t('menu.pasteFailed'), 'error');
    }
  }
  return (
    <div class="answer-box">
      <textarea
        rows={6}
        value={props.value}
        placeholder={props.placeholder ?? t('menu.answerPlaceholder')}
        spellcheck={false}
        autoComplete="off"
        onInput={(e) => props.onChange(e.currentTarget.value)}
        aria-label={t('menu.step.paste')}
      />
      <div class="form-actions start">
        {canPaste && (
          <button type="button" class="btn" onClick={() => void paste()}>
            <Icon name="paste" /> {t('menu.paste')}
          </button>
        )}
        <button type="button" class="btn btn-primary" disabled={!props.value.trim()} onClick={props.onRead}>
          {props.readLabel ?? t('menu.read')}
        </button>
      </div>
    </div>
  );
}

export function ProblemBox({ result, method, format, onUsePhotos }: { result: ImportResult; method: MenuMethod; format?: string; onUsePhotos: () => void }) {
  const p = result.problem!;
  const text =
    p === 'wrong_type' ? t('menu.problem.wrong_type', { type: result.otherType === 'recipe' ? t('menu.aRecipe') : (result.otherType ?? '?') }) : t(`menu.problem.${p}` as MessageKey);
  return (
    <div class="form-error problem-box" role="alert">
      <p>{text}</p>
      {(p === 'no_data' || p === 'no_dishes') && <CopyButton text={fixPrompt(format)} label={t('menu.copyFix')} />}
      {method === 'web' && (p === 'cannot_browse' || p === 'menu_not_found') && (
        <button type="button" class="btn" onClick={onUsePhotos}>
          <Icon name="camera" /> {t('menu.usePhotos')}
        </button>
      )}
    </div>
  );
}

export { CopyButton };

/* ---------- step 3 ---------- */

const FLAG_CYCLE: DietFlag[] = ['yes', 'on_request', 'no', 'unknown'];
const FLAG_SIGN: Record<DietFlag, string> = { yes: '✓', on_request: '(✓)', no: '✗', unknown: '?' };
const looseName = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

function ReviewStep(props: { info: PlaceInfo; scope: ImportScope; draft: ImportDraft; result: ImportResult; setDraft: (d: ImportDraft | null) => void }) {
  const { info, scope, draft, result: r, setDraft } = props;
  const p = info.place;
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [wiki, setWiki] = useState<Map<string, WikiPage | null> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [more, setMore] = useState('');
  const [moreProblem, setMoreProblem] = useState<ImportResult | null>(null);

  const titles = useMemo(
    () => [...new Set(r.dishes.flatMap((d) => [d.conceptKey ?? '', ...d.ingredients.map((i) => i.wiki ?? '')]).filter(Boolean))],
    [r.dishes],
  );
  const titlesKey = titles.join('|');
  useEffect(() => {
    let live = true;
    void checkTitles(titles, 96).then((m) => live && setWiki(m));
    return () => {
      live = false;
    };
  }, [titlesKey]);

  const setResult = (next: ImportResult) => setDraft({ ...draft, result: next });
  const facts = useMemo(() => (scope === 'place' && r.place ? factChanges(p, r.place) : []), [scope, r.place, p]);
  const picked = new Set(draft.picked ?? []);
  const togglePick = (field: string) => {
    const next = new Set(picked);
    if (next.has(field)) next.delete(field);
    else next.add(field);
    setDraft({ ...draft, picked: [...next] });
  };
  const setDish = (i: number, patch: Partial<ImportDish>, fixed: DishIssue[] = []) =>
    setResult({
      ...r,
      dishes: r.dishes.map((d, j) => (j === i ? { ...d, ...patch, issues: d.issues.filter((x) => !fixed.includes(x)) } : d)),
    });
  const removeDish = (i: number) => setResult({ ...r, dishes: r.dishes.filter((_, j) => j !== i) });
  const setMeta = (patch: Partial<ImportResult['meta']>) => setResult({ ...r, meta: { ...r.meta, ...patch } });

  const lastName = (() => {
    const n = r.notices.find((x) => x.code === 'truncated' || x.code === 'partial');
    return n && 'last' in n ? n.last : (r.dishes[r.dishes.length - 1]?.nameOrig ?? '');
  })();
  const withIssues = r.dishes.filter((d) => d.issues.length).length;
  // the current menu's prices by dish key, to show what changes (same currency only)
  const before = useMemo(() => {
    const m = new Map<string, number>();
    if (!info.menu || (info.menu.currency ?? 'EUR') !== r.meta.currency) return m;
    for (const d of info.dishes) if (d.key && d.price != null) m.set(d.key, d.price);
    return m;
  }, [info.menu?.id, r.meta.currency]);
  const keys = useMemo(() => dishKeys(r.dishes.map((d) => ({ nameOrig: d.nameOrig, name: d.name }))), [r.dishes]);
  const wasOf = (i: number) => before.get(keys[i]);
  const reviewChanges = before.size ? menuPriceChanges(r.dishes.map((d, i) => ({ price: d.price ?? undefined, prevPrice: wasOf(i) }))) : null;
  const notices = r.notices.filter((n) => n.code !== 'truncated' && n.code !== 'partial');
  const checked = wiki ? titles.filter((x) => wiki.has(x)) : [];
  const found = wiki ? checked.filter((x) => wiki.get(x)).length : 0;
  const nameMismatch = !!r.meta.name && !looseName(r.meta.name).includes(looseName(p.name)) && !looseName(p.name).includes(looseName(r.meta.name));

  function readMore() {
    const next = parseMenuAnswer(more, r.meta.currency);
    if (next.problem) return setMoreProblem(next);
    setMoreProblem(null);
    setMore('');
    setMoreOpen(false);
    const joined = appendAnswer(r, next);
    showNotice(tn('menu.added', joined.dishes.length - r.dishes.length));
    setResult(joined);
  }

  async function save() {
    const currency = r.meta.currency.trim().toUpperCase();
    const menuDate = (r.meta.menuDate ?? '').trim();
    if (r.dishes.length) {
      if (!/^[A-Z]{3}$/.test(currency)) return setError(t('menu.badCurrency'));
      if (menuDate && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(menuDate)) return setError(t('menu.badDate'));
    }
    const changes: Record<string, unknown> = {};
    for (const c of facts) if (picked.has(c.field)) changes[c.field] = c.to;
    if (scope === 'menu' && !r.dishes.length) return;
    setError('');
    setBusy(true);
    try {
      if (Object.keys(changes).length) await write('place.update', { id: p.id, changes, lang: lang.value });
      if (r.dishes.length) {
        await write(
          'menu.import',
          {
            placeId: p.id,
            clientId: draft.clientId,
            menu: { method: methodOf(draft, r), currency, menuDate: menuDate || undefined, sources: r.meta.sources, priceLevel: r.meta.priceLevel },
            dishes: r.dishes.map((d) => toServerDish(withCheckedWiki(d, wiki))),
          },
          90_000,
        );
      }
      storeImportDraft(scope, p.id, null);
      // Pictures last (the dishes must exist): in the background, they appear when the server is done.
      const pictures = scope === 'place' ? [...placePictures(r), ...dishPictures(r)] : dishPictures(r);
      const wikiTitle = typeof changes.wiki === 'string' ? changes.wiki : p.wiki;
      if (scope === 'place' || pictures.length) void importPictures(p.id, { pictures, wiki: wikiTitle, scan: scope === 'place' }, { quiet: true });
      showNotice(r.dishes.length ? tn('menu.saved', r.dishes.length) : t('import.saved'));
      if (draft.fromAdd) replaceRoute(hrefPlace(p.id));
      else back(hrefPlace(p.id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const groups = useMemo(() => {
    const out: { title: string; items: { d: ImportDish; i: number }[] }[] = [];
    r.dishes.forEach((d, i) => {
      if (onlyIssues && !d.issues.length) return;
      const title = pickName(d.section, lang.value);
      const last = out[out.length - 1];
      if (last && last.title === title) last.items.push({ d, i });
      else out.push({ title, items: [{ d, i }] });
    });
    return out;
  }, [r.dishes, onlyIssues, lang.value]);

  const canSave = r.dishes.length > 0 || (scope === 'place' && (picked.size > 0 || r.pictures.length > 0 || !!p.website || !!p.wiki));
  return (
    <>
      {scope === 'place' && <FactsReview facts={facts} picked={picked} onToggle={togglePick} country={info.country} pictures={r.pictures.length} />}
      {scope === 'place' && <h3 class="sub-head">{t('import.menu')}</h3>}
      {r.dishes.length > 0 ? (
        <p class="review-summary">
          <strong>{tn('menu.found', r.dishes.length)}</strong> {t('menu.reviewHint')}
          {reviewChanges && (
            <span class="review-changes">
              {' '}
              {t('menu.reviewChanges')} {changesText(reviewChanges)}.
            </span>
          )}
        </p>
      ) : (
        <p class="muted">{t('import.noMenu')}</p>
      )}
      {nameMismatch && (
        <p class="form-error" role="alert">
          {t('menu.nameMismatch', { name: r.meta.name ?? '' })}
        </p>
      )}
      {notices.length > 0 && (
        <ul class="import-notices">
          {notices.map((n, i) => (
            <li key={i}>{noticeText(n)}</li>
          ))}
        </ul>
      )}

      {(r.incomplete || (moreOpen && r.dishes.length > 0)) && (
        <div class="more-box">
          {r.incomplete && <p>{t('menu.incomplete', { n: r.dishes.length, last: lastName })}</p>}
          {r.incomplete && <CopyButton text={continuePrompt(lastName)} label={t('menu.copyContinue')} primary />}
          <AnswerBox value={more} onChange={setMore} onRead={readMore} placeholder={t('menu.pasteRest')} readLabel={t('menu.addDishes')} />
          {moreProblem && <ProblemBox result={moreProblem} method={draft.method} onUsePhotos={() => setMoreProblem(null)} />}
        </div>
      )}
      {!r.incomplete && !moreOpen && r.dishes.length > 0 && (
        <button type="button" class="link-btn" onClick={() => setMoreOpen(true)}>
          {t('menu.pasteMore')}
        </button>
      )}

      {r.dishes.length > 0 && <div class="field-row">
        <label class="field small-field">
          <span>{t('menu.currency')}</span>
          <input
            defaultValue={r.meta.currency}
            maxLength={3}
            autoCapitalize="characters"
            onChange={(e) => setMeta({ currency: e.currentTarget.value.trim().toUpperCase() })}
          />
        </label>
        <label class="field">
          <span>{t('menu.menuDate')}</span>
          <input
            defaultValue={r.meta.menuDate ?? ''}
            placeholder={t('menu.menuDateHint')}
            inputMode="numeric"
            onChange={(e) => setMeta({ menuDate: e.currentTarget.value.trim() || undefined })}
          />
        </label>
      </div>}

      <p class="muted small wiki-status">
        {!titles.length
          ? ''
          : !wiki
            ? t('menu.wikiChecking')
            : checked.length < titles.length
              ? t('menu.wikiOffline')
              : t('menu.wikiResult', { found, total: titles.length })}
      </p>

      {withIssues > 0 && (
        <label class="check-line">
          <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.currentTarget.checked)} />
          <span>{tn('menu.onlyIssues', withIssues)}</span>
        </label>
      )}

      {groups.map((g, gi) => (
        <section class="review-group" key={`${gi}|${g.title}`}>
          {g.title && <h3 class="sub-head">{g.title}</h3>}
          <ul class="dish-edits">
            {g.items.map(({ d, i }) => (
              <DishEditor
                key={`${i}|${d.nameOrig}|${d.price}`}
                dish={d}
                was={wasOf(i)}
                currency={r.meta.currency}
                thumb={d.conceptKey ? wiki?.get(d.conceptKey)?.thumb : undefined}
                onChange={(patch, fixed) => setDish(i, patch, fixed)}
                onRemove={() => removeDish(i)}
              />
            ))}
          </ul>
        </section>
      ))}

      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}
      <div class="form-actions sticky-actions">
        <button
          type="button"
          class="btn"
          disabled={busy}
          onClick={() => {
            if (confirm(t('menu.startOverConfirm'))) setDraft(null);
          }}
        >
          {t('menu.startOver')}
        </button>
        <span class="grow" />
        <button type="button" class="btn btn-primary" disabled={busy || !canSave} onClick={() => void save()}>
          {busy && <span class="spinner" aria-hidden="true" />} {r.dishes.length ? tn('menu.saveN', r.dishes.length) : t('common.save')}
        </button>
      </div>
      {r.dishes.length > 0 && <p class="muted small">{info.menu ? t('menu.replaceHint') : t('menu.saveHint')}</p>}
    </>
  );
}

/** A price this far from the current menu's is probably misread ("139" for "13.90"). */
const JUMP = 1.5;

function DishEditor(props: {
  dish: ImportDish;
  /** The dish's price on the current menu. */
  was?: number;
  currency: string;
  thumb?: string;
  onChange: (patch: Partial<ImportDish>, fixed?: DishIssue[]) => void;
  onRemove: () => void;
}) {
  const d = props.dish;
  const translated = pickName(d.name, lang.value);
  const change = props.was && d.price != null ? dishPriceChange({ price: d.price, prevPrice: props.was }) : null;
  const jump = change !== null && (1 + change > JUMP || 1 + change < 1 / JUMP);
  return (
    <li class={`dish-edit${d.issues.length ? ' has-issue' : ''}`}>
      {props.thumb ? (
        <img class="dish-edit-thumb" src={props.thumb} alt="" width={44} height={44} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
      ) : (
        <span class="dish-edit-thumb is-empty" aria-hidden="true">
          <Icon name="dish" />
        </span>
      )}
      <div class="dish-edit-body">
        <input
          class="dish-edit-name"
          defaultValue={d.nameOrig}
          maxLength={120}
          aria-label={t('menu.dishName')}
          onChange={(e) => {
            const v = e.currentTarget.value.trim();
            if (v) props.onChange({ nameOrig: v }, ['name_from_translation']);
          }}
        />
        {translated && looseName(translated) !== looseName(d.nameOrig) && <span class="dish-edit-sub">{translated}</span>}
        <div class="dish-edit-row">
          <input
            class={`dish-edit-price${d.price === null ? ' is-missing' : ''}`}
            defaultValue={d.price === null ? '' : String(d.price)}
            inputMode="decimal"
            placeholder={t('menu.noPrice')}
            aria-label={t('menu.price')}
            onChange={(e) => {
              const v = e.currentTarget.value.trim();
              const price = v ? parsePrice(v).value : null;
              props.onChange({ price }, price === null ? ['price_range'] : ['price_missing', 'price_range']);
            }}
          />
          {change !== null && <ChangeBadge change={change} title={t('menu.wasPriceNoDate', { price: formatPrice(props.was, props.currency, lang.value) })} />}
          <select
            value={d.course}
            aria-label={t('menu.course')}
            onChange={(e) => props.onChange({ course: e.currentTarget.value as Course }, ['course_unknown'])}
          >
            {COURSE_ORDER.map((c) => (
              <option key={c} value={c}>
                {t(`menu.course.${c}` as MessageKey)}
              </option>
            ))}
          </select>
        </div>
        <div class="diet-toggles">
          {DIETS.map((k: Diet) => {
            const flag = d.diet[k] ?? 'unknown';
            const name = `${label(DIET_LABELS, k)}: ${t(`menu.flag.${flag}` as MessageKey)}`;
            return (
              <button
                type="button"
                key={k}
                class={`diet-toggle f-${flag}`}
                title={name}
                aria-label={name}
                onClick={() => props.onChange({ diet: { ...d.diet, [k]: FLAG_CYCLE[(FLAG_CYCLE.indexOf(flag) + 1) % FLAG_CYCLE.length] } })}
              >
                {DIET_MARK[k]} {FLAG_SIGN[flag]}
              </button>
            );
          })}
        </div>
        {d.issues.length > 0 && <p class="dish-edit-issues">{d.issues.map((x) => t(`menu.issue.${x}` as MessageKey)).join(' · ')}</p>}
        {jump && <p class="dish-edit-issues">{t('menu.priceJump', { price: formatPrice(props.was, props.currency, lang.value) })}</p>}
      </div>
      <button type="button" class="icon-btn" onClick={props.onRemove} aria-label={t('menu.removeDish', { name: d.nameOrig })}>
        <Icon name="close" size={18} />
      </button>
    </li>
  );
}

/** How the menu was read: from the web if the assistant names web pages, else from photos. */
function methodOf(draft: ImportDraft, r: ImportResult): MenuMethod {
  if (r.kind !== 'restaurant') return draft.method;
  return r.meta.sources.some((s) => s.url) ? 'web' : 'photo';
}

/** Wikipedia picture of a dish in the size the menu shows (the check asked for small thumbnails). */
const dishImage = (thumb: string | undefined) => (thumb ? thumb.replace(/\/\d+px-([^/]+)$/, '/330px-$1') : undefined);

/**
 * Wikipedia titles as checked: canonical spelling, or left out when there is no such article.
 * Unchecked titles stay. The dish keeps the article's picture.
 */
function withCheckedWiki(d: ImportDish, wiki: Map<string, WikiPage | null> | null): ImportDish {
  if (!wiki) return d;
  const fix = (title: string | undefined) => {
    if (!title || !wiki.has(title)) return title;
    return wiki.get(title)?.title;
  };
  return {
    ...d,
    image: d.conceptKey ? dishImage(wiki.get(d.conceptKey)?.thumb) : undefined,
    conceptKey: fix(d.conceptKey),
    ingredients: d.ingredients.map((x) => {
      const wikiTitle = fix(x.wiki);
      const { wiki: _drop, ...rest } = x;
      return wikiTitle ? { ...rest, wiki: wikiTitle } : rest;
    }),
  };
}

/* ---------- scope "place": the restaurant's facts ---------- */

const isEmpty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Object.keys(v as object).length);

function FactsReview(props: { facts: FactChange[]; picked: Set<string>; onToggle: (field: string) => void; country: string; pictures: number }) {
  const { facts, picked, country } = props;
  const shown = (c: FactChange, v: unknown) => valueText(c.field, v, country);
  return (
    <section class="facts-review">
      <h3 class="sub-head">{t('import.facts')}</h3>
      {facts.length ? (
        <>
          <p class="muted small">{t('import.factsHint')}</p>
          <ul class="fact-changes">
            {facts.map((c) => (
              <li key={c.field}>
                <label class="check-line">
                  <input type="checkbox" checked={picked.has(c.field)} onChange={() => props.onToggle(c.field)} />
                  <span class="fact-change">
                    <span class="fact-field">{fieldLabel(c.field)}</span>
                    <span class="fact-to">{shown(c, c.to)}</span>
                    {!isEmpty(c.from) && <span class="fact-from muted small">{t('import.was', { value: shown(c, c.from) })}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p class="muted">{t('import.noNewFacts')}</p>
      )}
      <p class="muted small pictures-note">
        <Icon name="image" /> {props.pictures ? tn('import.pictures', props.pictures) : t('import.picturesScan')}
      </p>
    </section>
  );
}

function noticeText(n: ImportNotice): string {
  switch (n.code) {
    case 'no_menu':
      return t('import.noMenu');
    case 'truncated':
    case 'partial':
      return t('menu.incomplete', { n: n.n, last: n.last });
    case 'currency_missing':
      return t('menu.notice.currency_missing', { currency: n.currency });
    case 'json_repaired':
      return t('menu.notice.json_repaired');
    default:
      return tn(`menu.notice.${n.code}`, n.n);
  }
}
