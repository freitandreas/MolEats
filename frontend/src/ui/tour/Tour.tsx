import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { me } from '../../data/session';
import { t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { replaceRoute } from '../router';
import { tourOpen } from './state';

/**
 * The app tour: one step per part of the app, each on its page with the control it is about
 * highlighted (or as a card in the middle when that control is not on screen, e.g. on a phone).
 */
interface Step {
  /** The page for this step. */
  route?: string;
  /** What to point at: the first visible match. */
  target?: string[];
  /** tour.<id>.title and tour.<id>.text */
  id: string;
}

const steps = (signedIn: boolean): Step[] => [
  { id: 'welcome', route: '#/' },
  { id: 'map', route: '#/', target: ['.map-controls .select'] },
  { id: 'search', route: '#/list', target: ['.topbar .searchbox'] },
  { id: 'filters', route: '#/list', target: ['.topbar .filter-btn'] },
  { id: 'place', route: '#/list', target: ['.list .card'] },
  { id: 'add', route: '#/list', target: ['.list-head .add-btn', '.add-btn', '.icon-btn.floating'] },
  { id: 'recipes', route: '#/recipes', target: ['.recipe-tabs a[href="#/recipes"]'] },
  { id: 'cook', route: '#/recipes/cook', target: ['.recipe-tabs a[href="#/recipes/cook"]'] },
  { id: 'plan', route: '#/recipes/plan', target: ['.recipe-tabs a[href="#/recipes/plan"]'] },
  { id: 'shopping', route: '#/recipes/shopping', target: ['.recipe-tabs a[href="#/recipes/shopping"]'] },
  { id: 'prices', route: '#/recipes/prices', target: ['.recipe-tabs a[href="#/recipes/prices"]'] },
  ...(signedIn ? [{ id: 'notify', target: ['.topbar .bell-btn'] }] : []),
  { id: signedIn ? 'profile' : 'account', target: ['.topbar .account-btn'] },
  { id: 'more', target: ['.topbar .more-btn'] },
  { id: 'done', route: '#/' },
];

/** How long to wait for a page (and its lazy chunk) to show the step's control. */
const WAIT_MS = 2000;
const GAP = 12;

function findVisible(selectors: string[] | undefined): Element | null {
  for (const s of selectors ?? []) {
    for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight) return el;
    }
  }
  return null;
}

export function Tour() {
  const list = useMemo(() => steps(!!me.value), []);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [ready, setReady] = useState(false);
  const startHash = useRef(location.hash || '#/');
  const card = useRef<HTMLDivElement>(null);
  const step = list[i];
  const last = i === list.length - 1;

  const close = () => {
    tourOpen.value = false;
    replaceRoute(startHash.current);
  };
  const move = (d: number) => setI((n) => Math.min(list.length - 1, Math.max(0, n + d)));

  // Open the step's page, then wait for its control to appear.
  useEffect(() => {
    setReady(false);
    if (step.route && location.hash !== step.route) replaceRoute(step.route);
    let el: Element | null = null;
    let frame = 0;
    const until = performance.now() + WAIT_MS;
    const look = () => {
      el = findVisible(step.target);
      if (!el && step.target && performance.now() < until) {
        frame = requestAnimationFrame(look);
        return;
      }
      if (el) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
      setReady(true);
    };
    frame = requestAnimationFrame(look);
    const follow = () => el && setRect(el.getBoundingClientRect());
    addEventListener('resize', follow);
    addEventListener('scroll', follow, true);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('resize', follow);
      removeEventListener('scroll', follow, true);
    };
  }, [i]);

  useEffect(() => {
    if (ready) card.current?.focus();
  }, [ready, i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') move(1);
      else if (e.key === 'ArrowLeft') move(-1);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  // The card goes below the control if it sits in the upper half, else above; in the middle without one.
  // (Preact 11 adds no units: lengths are written with px.)
  const px = (n: number) => `${Math.round(n)}px`;
  const width = Math.min(360, innerWidth - 2 * GAP);
  let pos: Record<string, string> = { left: px((innerWidth - width) / 2), top: '50%', transform: 'translateY(-50%)' };
  if (rect && rect.height < innerHeight * 0.5) {
    const left = px(Math.min(Math.max(GAP, rect.left + rect.width / 2 - width / 2), innerWidth - width - GAP));
    pos = rect.top + rect.height / 2 < innerHeight / 2 ? { left, top: px(rect.bottom + GAP) } : { left, bottom: px(innerHeight - rect.top + GAP) };
  }

  return (
    <div class="tour" onClick={(e) => e.stopPropagation()}>
      {rect && ready ? (
        <div class="tour-spot" style={{ top: px(rect.top - 6), left: px(rect.left - 6), width: px(rect.width + 12), height: px(rect.height + 12) }} />
      ) : (
        <div class="tour-dim" />
      )}
      {ready && (
        <div
          ref={card}
          class={`tour-card${rect ? '' : ' is-centered'}`}
          style={{ ...pos, width: px(width) }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-title"
          aria-describedby="tour-text"
          tabIndex={-1}
        >
          <p class="tour-count muted small">{t('tour.count', { n: i + 1, total: list.length })}</p>
          <h2 id="tour-title">{t(`tour.${step.id}.title` as MessageKey)}</h2>
          <p id="tour-text">{t(`tour.${step.id}.text` as MessageKey)}</p>
          <div class="tour-actions">
            {!last && (
              <button type="button" class="link-btn tour-skip" onClick={close}>
                {t('tour.skip')}
              </button>
            )}
            <span class="grow" />
            {i > 0 && (
              <button type="button" class="btn btn-sm" onClick={() => move(-1)}>
                {t('tour.back')}
              </button>
            )}
            <button type="button" class="btn btn-primary btn-sm" onClick={() => (last ? close() : move(1))}>
              {last ? t('tour.finish') : t('tour.next')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
