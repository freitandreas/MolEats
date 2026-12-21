import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { recipeInfoById } from '../../data/store';
import { clock, findTimers, stepIngredients, type StepTimer } from '../../domain/cooking';
import { lt, t, tn } from '../../i18n';
import type { RecipeData } from '../../types';
import { Icon } from '../icons';
import { back, hrefRecipe } from '../router';
import { ingredientLine } from './parts';

/**
 * Cooking mode: one step at a time in large type, the screen stays on, durations in a step start a
 * timer with one tap (it rings and vibrates at the end, also while on another step), and each step
 * lists the ingredients it mentions. Step and timers survive a reload (sessionStorage).
 */
interface Timer {
  id: string;
  step: number;
  label: string;
  total: number;
  /** Running: when it ends (ms). Paused: undefined. */
  endsAt?: number;
  /** Paused: seconds left. */
  left?: number;
  rang?: boolean;
}

interface Saved {
  step: number;
  timers: Timer[];
  checked: number[];
}

const storeKey = (id: string) => `moleats.cooking.${id}`;
function loadSaved(id: string): Saved | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(storeKey(id)) ?? 'null') as Saved | null;
    return s && typeof s.step === 'number' && Array.isArray(s.timers) ? s : null;
  } catch {
    return null;
  }
}

const leftOf = (x: Timer, now: number) => (x.endsAt !== undefined ? (x.endsAt - now) / 1000 : (x.left ?? 0));

/** Keeps the screen on while cooking (where the browser can). */
function useWakeLock(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void>; addEventListener: (e: string, f: () => void) => void }> } };
    if (!nav.wakeLock) return;
    let lock: Awaited<ReturnType<NonNullable<typeof nav.wakeLock>['request']>> | null = null;
    let live = true;
    const get = async () => {
      try {
        lock = await nav.wakeLock!.request('screen');
        if (!live) return void lock.release();
        setOn(true);
        lock.addEventListener('release', () => setOn(false));
      } catch {
        setOn(false);
      }
    };
    void get();
    // The lock ends when the page is hidden; take it again on return.
    const again = () => document.visibilityState === 'visible' && void get();
    document.addEventListener('visibilitychange', again);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', again);
      void lock?.release().catch(() => {});
    };
  }, []);
  return on;
}

let audio: AudioContext | null = null;
/** Three short beeps (the tap that started the timer allowed sound). */
function ring() {
  try {
    navigator.vibrate?.([300, 150, 300, 150, 300]);
    audio ??= new AudioContext();
    const now = audio.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, now + i * 0.45);
      g.gain.exponentialRampToValueAtTime(0.3, now + i * 0.45 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.45 + 0.3);
      o.connect(g).connect(audio.destination);
      o.start(now + i * 0.45);
      o.stop(now + i * 0.45 + 0.32);
    }
  } catch {
    /* no sound: the timer still flashes */
  }
}

export function CookMode({ id, servings: wanted }: { id: string; servings?: number }) {
  const info = recipeInfoById.value.get(id);
  const data = info?.data;
  if (!info || !data) {
    return (
      <div class="cook-mode">
        <p class="muted">{t('common.loading')}</p>
      </div>
    );
  }
  return <CookSteps id={id} title={lt(info.recipe.title)} data={data} servings={wanted && wanted > 0 && wanted <= 100 ? wanted : data.servings} />;
}

function CookSteps({ id, title, data, servings }: { id: string; title: string; data: RecipeData; servings: number }) {
  const saved = useMemo(() => loadSaved(id), [id]);
  // Step 0 lists everything to get ready; steps 1… are the recipe's.
  const [step, setStep] = useState(Math.min(saved?.step ?? 0, data.steps.length));
  const [timers, setTimers] = useState<Timer[]>(saved?.timers ?? []);
  const [checked, setChecked] = useState<Set<number>>(new Set(saved?.checked ?? []));
  const [now, setNow] = useState(Date.now());
  const screenOn = useWakeLock();
  const items = useMemo(() => data.groups.flatMap((g) => g.items), [data]);
  const names = useMemo(() => items.map((i) => lt(i.name)), [items]);
  const last = data.steps.length;
  const text = step > 0 ? lt(data.steps[step - 1]) : '';
  const stepTimers = useMemo(() => findTimers(text), [text]);
  const used = useMemo(() => (step > 0 ? stepIngredients(text, names) : []), [text, names, step]);
  const main = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(storeKey(id), JSON.stringify({ step, timers, checked: [...checked] } satisfies Saved));
    } catch {
      /* private mode */
    }
  }, [id, step, timers, checked]);

  // Tick while a timer runs; ring once when one reaches zero.
  const running = timers.some((x) => x.endsAt !== undefined && !x.rang);
  useEffect(() => {
    if (!running) return;
    const h = setInterval(() => {
      const n = Date.now();
      setNow(n);
      setTimers((list) => {
        let changed = false;
        const next = list.map((x) => {
          if (x.endsAt !== undefined && !x.rang && x.endsAt <= n) {
            changed = true;
            return { ...x, rang: true };
          }
          return x;
        });
        if (changed) ring();
        return changed ? next : list;
      });
    }, 500);
    return () => clearInterval(h);
  }, [running]);

  useEffect(() => {
    main.current?.focus();
  }, [step]);

  const goTo = (n: number) => setStep(Math.max(0, Math.min(last, n)));
  /** Relative moves read the current step (two quick key presses move two steps). */
  const move = (d: number) => setStep((s) => Math.max(0, Math.min(last, s + d)));
  const close = () => {
    try {
      sessionStorage.removeItem(storeKey(id));
    } catch {
      /* ignore */
    }
    back(hrefRecipe(id));
  };

  // Keyboard and swipe
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
      if (e.key === 'ArrowRight') move(1);
      else if (e.key === 'ArrowLeft') move(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [last]);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  function startTimer(st: StepTimer) {
    const existing = timers.find((x) => x.step === step && x.label === st.text);
    if (existing) return;
    setTimers([...timers, { id: crypto.randomUUID(), step, label: st.text, total: st.seconds, endsAt: Date.now() + st.seconds * 1000 }]);
    setNow(Date.now());
    // Unlock sound on this tap (browsers only allow it after a gesture).
    try {
      audio ??= new AudioContext();
      void audio.resume();
    } catch {
      /* no sound */
    }
  }
  const pause = (x: Timer) =>
    setTimers(timers.map((y) => (y.id === x.id ? (y.endsAt !== undefined ? { ...y, endsAt: undefined, left: leftOf(y, Date.now()) } : { ...y, endsAt: Date.now() + (y.left ?? 0) * 1000, left: undefined }) : y)));
  const remove = (x: Timer) => setTimers(timers.filter((y) => y.id !== x.id));

  // The step text with its durations as buttons.
  const parts: (string | StepTimer)[] = [];
  let at = 0;
  for (const st of stepTimers) {
    parts.push(text.slice(at, st.start), st);
    at = st.end;
  }
  parts.push(text.slice(at));

  return (
    <div
      class="cook-mode"
      onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
      onPointerUp={(e) => {
        const s = swipe.current;
        swipe.current = null;
        if (!s || (e.target as HTMLElement).closest('button, a, input, label')) return;
        const dx = e.clientX - s.x;
        if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(e.clientY - s.y)) move(dx < 0 ? 1 : -1);
      }}
    >
      <header class="cook-head">
        <button type="button" class="icon-btn" onClick={close} aria-label={t('cooking.close')}>
          <Icon name="close" />
        </button>
        <div class="cook-title">
          <strong>{title}</strong>
          <small class="muted">
            {step === 0 ? t('cooking.ready') : t('cooking.stepOf', { n: step, total: last })}
            {screenOn ? ` · ${t('cooking.screenOn')}` : ''}
          </small>
        </div>
      </header>
      <div class="cook-progress" aria-hidden="true">
        {Array.from({ length: last + 1 }, (_, i) => (
          <span key={i} class={i < step ? 'done' : i === step ? 'now' : ''} />
        ))}
      </div>

      <div class="cook-main" ref={main} tabIndex={-1} aria-live="polite">
        {step === 0 ? (
          <section>
            <h1 class="cook-step-title">{t('cooking.getReady')}</h1>
            <p class="muted">{tn('cooking.forServings', servings)}</p>
            <ul class="cook-checklist">
              {items.map((item, i) => {
                const line = ingredientLine(item, data.servings, servings);
                return (
                  <li key={i}>
                    <label>
                      <input
                        type="checkbox"
                        checked={checked.has(i)}
                        onChange={() => {
                          const next = new Set(checked);
                          if (next.has(i)) next.delete(i);
                          else next.add(i);
                          setChecked(next);
                        }}
                      />
                      <span class="amount">{line.amount}</span>
                      <span>
                        {line.name}
                        {line.note && <span class="muted">, {line.note}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <section>
            <p class="cook-step-text">
              {parts.map((p, i) =>
                typeof p === 'string' ? (
                  p
                ) : (
                  <button type="button" key={i} class="cook-timer-chip" onClick={() => startTimer(p)} aria-label={t('cooking.startTimer', { time: p.text })}>
                    <Icon name="timer" size={18} />
                    {p.text}
                  </button>
                ),
              )}
            </p>
            {used.length > 0 && (
              <div class="cook-uses">
                <h2>{t('cooking.forThisStep')}</h2>
                <ul>
                  {used.map((i) => {
                    const line = ingredientLine(items[i], data.servings, servings);
                    return (
                      <li key={i}>
                        <span class="amount">{line.amount}</span> {line.name}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        )}
      </div>

      {timers.length > 0 && (
        <ul class="cook-timers" aria-label={t('cooking.timers')}>
          {timers.map((x) => {
            const left = leftOf(x, now);
            const done = left <= 0 && x.endsAt !== undefined;
            return (
              <li key={x.id} class={`cook-timer${done ? ' is-done' : ''}${x.endsAt === undefined ? ' is-paused' : ''}`} role={done ? 'alert' : undefined}>
                <button type="button" class="cook-timer-step" onClick={() => goTo(x.step)} title={t('cooking.toStep', { n: x.step })}>
                  {t('cooking.stepShort', { n: x.step })}
                </button>
                <strong class="cook-timer-time">{done ? t('cooking.timeUp') : clock(left)}</strong>
                <span class="muted small">{x.label}</span>
                {!done && (
                  <button type="button" class="icon-btn" onClick={() => pause(x)} aria-label={x.endsAt === undefined ? t('cooking.resume') : t('cooking.pause')}>
                    <Icon name={x.endsAt === undefined ? 'play' : 'pause'} size={18} />
                  </button>
                )}
                <button type="button" class="icon-btn" onClick={() => remove(x)} aria-label={t('cooking.removeTimer')}>
                  <Icon name="close" size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <footer class="cook-foot">
        <button type="button" class="btn" disabled={step === 0} onClick={() => move(-1)}>
          <Icon name="back" size={18} /> {t('cooking.prev')}
        </button>
        {step < last ? (
          <button type="button" class="btn btn-primary" onClick={() => move(1)}>
            {step === 0 ? t('cooking.start') : t('cooking.next')} <Icon name="next" size={18} />
          </button>
        ) : (
          <button type="button" class="btn btn-primary" onClick={close}>
            <Icon name="check" size={18} /> {t('cooking.done')}
          </button>
        )}
      </footer>
    </div>
  );
}
