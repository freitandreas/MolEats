import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { regularUnit, type Per, type PriceRow } from '../../domain/prices';
import { formatDay, locale, t } from '../../i18n';
import { money, perText } from './format';

/**
 * Price history of one product: a stepped line per chain (the regular price per kg / l / piece holds
 * until the next price seen), a marker per price seen, crosshair and tooltip on hover or with the arrow
 * keys. Colour follows the chain (a fixed slot), never its rank; the legend names every line and the
 * price list below the chart is its table view.
 */
export interface ChartSeries {
  chain: string;
  name: string;
  /** 1–8, 0 = other (grey). */
  slot: number;
  rows: PriceRow[];
}

interface Point {
  day: string;
  t: number;
  v: number;
  row: PriceRow;
}

const H = 220;
const PAD = { top: 12, right: 12, bottom: 26, left: 52 };
const DAY = 864e5;
const dayTime = (d: string) => Date.parse(`${d}T12:00:00Z`);

function niceStep(range: number, count: number): number {
  const raw = range / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

export function yTicks(min: number, max: number): number[] {
  if (min === max) {
    min = min * 0.9;
    max = max * 1.1 || 1;
  }
  const step = niceStep(max - min, 4);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

function xTicks(t0: number, t1: number, width: number): { t: number; label: string }[] {
  const days = (t1 - t0) / DAY;
  if (days <= 80) {
    // short spans: days ("1 Nov"), every week or two
    const step = (days <= 28 ? 7 : 14) * DAY;
    const fmt = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const out: { t: number; label: string }[] = [];
    for (let tm = t0 + step / 2; tm <= t1; tm += step) out.push({ t: tm, label: fmt.format(new Date(tm)) });
    return out;
  }
  const months = Math.max(1, Math.round((t1 - t0) / (30 * DAY)));
  const every = [1, 2, 3, 6, 12, 24].find((m) => months / m <= Math.max(2, Math.floor(width / 90))) ?? 24;
  const out: { t: number; label: string }[] = [];
  const d = new Date(t0);
  let m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  let lastYear = -1;
  while (m.getTime() <= t1) {
    if (m.getUTCMonth() % every === 0) {
      const y = m.getUTCFullYear();
      const label = new Intl.DateTimeFormat(locale(), { month: 'short', ...(y !== lastYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(m);
      out.push({ t: m.getTime(), label });
      lastYear = y;
    }
    m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));
  }
  return out;
}

export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function PriceChart({ series, per, currency }: { series: ChartSeries[]; per: Per; currency: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const lines = useMemo(
    () =>
      series
        .map((s) => {
          // one point per day (the last price seen that day)
          const byDay = new Map<string, PriceRow>();
          for (const r of [...s.rows].sort((a, b) => a.date.localeCompare(b.date) || (a.rev ?? 0) - (b.rev ?? 0))) byDay.set(r.date, r);
          const pts: Point[] = [...byDay.values()].map((row) => ({ day: row.date, t: dayTime(row.date), v: regularUnit(row), row }));
          return { ...s, pts };
        })
        .filter((s) => s.pts.length),
    [series],
  );
  const all = lines.flatMap((l) => l.pts);
  const days = [...new Set(all.map((p) => p.t))].sort((a, b) => a - b);
  if (!all.length) return null;

  let t0 = days[0];
  let t1 = days[days.length - 1];
  if (t1 - t0 < 30 * DAY) {
    t0 -= 15 * DAY;
    t1 += 15 * DAY;
  }
  const ticks = yTicks(Math.min(...all.map((p) => p.v)), Math.max(...all.map((p) => p.v)));
  const y0 = ticks[0];
  const y1 = ticks[ticks.length - 1];
  const w = Math.max(240, width);
  const plotW = w - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (tm: number) => PAD.left + ((tm - t0) / (t1 - t0)) * plotW;
  const y = (v: number) => PAD.top + (1 - (v - y0) / (y1 - y0 || 1)) * plotH;
  const fmt = (v: number) => money(v, currency);

  const stepPath = (pts: Point[]) =>
    pts.map((p, i) => (i === 0 ? `M${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}` : `H${x(p.t).toFixed(1)}V${y(p.v).toFixed(1)}`)).join('');

  const hoverT = hover !== null ? days[hover] : null;
  const valueAt = (pts: Point[], tm: number) => {
    let cur: Point | undefined;
    for (const p of pts) if (p.t <= tm) cur = p;
    return cur;
  };
  const tip =
    hoverT !== null
      ? lines
          .map((l) => ({ l, p: valueAt(l.pts, hoverT) }))
          .filter((x): x is { l: (typeof lines)[number]; p: Point } => !!x.p)
          .sort((a, b) => a.p.v - b.p.v)
      : [];

  function onMove(e: PointerEvent) {
    const svg = e.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * w;
    let best = 0;
    for (let i = 1; i < days.length; i++) if (Math.abs(x(days[i]) - px) < Math.abs(x(days[best]) - px)) best = i;
    setHover(best);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = hover ?? (e.key === 'ArrowLeft' ? days.length : -1);
    setHover(Math.max(0, Math.min(days.length - 1, i + (e.key === 'ArrowLeft' ? -1 : 1))));
  }
  const tipLeft = hoverT !== null ? x(hoverT) / w : 0;

  return (
    <div class="price-chart" ref={box}>
      {lines.length >= 2 && (
        <ul class="chart-legend">
          {lines.map((l) => (
            <li key={l.chain}>
              <span class={`legend-swatch series-${l.slot}`} aria-hidden="true" />
              {l.name}
            </li>
          ))}
        </ul>
      )}
      <div class="chart-plot">
        {width > 0 && (
          <svg
            width={w}
            height={H}
            viewBox={`0 0 ${w} ${H}`}
            role="img"
            tabIndex={0}
            aria-label={t('prices.chartLabel', { per: perText(per) })}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
          >
            <g class="chart-grid">
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={PAD.left} x2={w - PAD.right} y1={y(v)} y2={y(v)} />
                  <text x={PAD.left - 6} y={y(v)} dy="0.32em" text-anchor="end">
                    {fmt(v)}
                  </text>
                </g>
              ))}
              {xTicks(t0, t1, plotW).map((tk) => (
                <text key={tk.t} x={x(tk.t)} y={H - 6} text-anchor="middle">
                  {tk.label}
                </text>
              ))}
            </g>
            {hoverT !== null && <line class="chart-crosshair" x1={x(hoverT)} x2={x(hoverT)} y1={PAD.top} y2={H - PAD.bottom} />}
            {lines.map((l) => {
              const end = l.pts[l.pts.length - 1];
              return (
                <g key={l.chain} class={`chart-series series-${l.slot}`}>
                  {l.pts.length > 1 && <path d={stepPath(l.pts)} />}
                  {end.t < days[days.length - 1] && (
                    // no newer price seen: the last one, held (dashed) to the newest day of the chart
                    <path class="chart-hold" d={`M${x(end.t).toFixed(1)},${y(end.v).toFixed(1)}H${x(days[days.length - 1]).toFixed(1)}`} />
                  )}
                  {l.pts.map((p) => (
                    <circle key={p.day} cx={x(p.t)} cy={y(p.v)} r={hoverT === p.t ? 5.5 : 4} class={p.row.regular ? 'is-offer' : ''} />
                  ))}
                </g>
              );
            })}
          </svg>
        )}
        {hoverT !== null && tip.length > 0 && (
          <div class={`chart-tip${tipLeft > 0.6 ? ' is-left' : ''}`} style={{ left: `${tipLeft * 100}%` }} role="status">
            <strong>{formatDay(new Date(hoverT))}</strong>
            {tip.map(({ l, p }) => (
              <span key={l.chain} class="chart-tip-row">
                <span class={`legend-swatch series-${l.slot}`} aria-hidden="true" />
                <span>{l.name}</span>
                <span class="chart-tip-value">
                  {fmt(p.v)}
                  {perText(per)}
                </span>
                {p.t !== hoverT && <span class="muted small">{formatDay(new Date(p.t))}</span>}
                {p.t === hoverT && p.row.regular && <span class="muted small">{t('prices.onOffer', { price: fmt(p.row.unitPrice) })}</span>}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
