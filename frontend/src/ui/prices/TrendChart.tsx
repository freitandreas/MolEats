import { useState } from 'preact/hooks';
import type { TrendPoint } from '../../domain/prices';
import { formatNumber, locale, t, tn } from '../../i18n';
import { pctText } from './format';
import { useWidth, yTicks } from './PriceChart';

/**
 * Price trends as lines: the change since each line's first month (0 % = as then), one point per
 * month, filled where prices were compared that month. Crosshair and tooltip on hover or with the
 * arrow keys; a legend for two or more lines; the table below is its table view. Colour follows the
 * chain's fixed slot (0 = all shops, grey).
 */
export interface TrendSeries {
  key: string;
  name: string;
  slot: number;
  points: TrendPoint[];
}

const H = 200;
const PAD = { top: 12, right: 12, bottom: 26, left: 48 };

const monthDate = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 15));
export const monthText = (m: string, long = false) =>
  new Intl.DateTimeFormat(locale(), { month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' }).format(monthDate(m));
const change = (p: TrendPoint, first: TrendPoint) => p.index / first.index - 1;

export function TrendChart({ series, months, label }: { series: TrendSeries[]; months: string[]; label: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const lines = series.filter((s) => s.points.length);
  if (!lines.length) return null;

  const values = lines.flatMap((l) => l.points.map((p) => change(p, l.points[0]) * 100));
  const ticks = yTicks(Math.min(0, ...values), Math.max(0, ...values));
  const y0 = ticks[0];
  const y1 = ticks[ticks.length - 1];
  const w = Math.max(240, width);
  const plotW = w - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (months.length === 1 ? plotW / 2 : (i / (months.length - 1)) * plotW);
  const y = (pct: number) => PAD.top + (1 - (pct - y0) / (y1 - y0 || 1)) * plotH;
  const at = (m: string) => months.indexOf(m);
  const every = Math.max(1, Math.ceil(months.length / Math.max(2, Math.floor(plotW / 70))));

  function onMove(e: PointerEvent) {
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * w;
    let best = 0;
    for (let i = 1; i < months.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setHover(best);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = hover ?? (e.key === 'ArrowLeft' ? months.length : -1);
    setHover(Math.max(0, Math.min(months.length - 1, i + (e.key === 'ArrowLeft' ? -1 : 1))));
  }
  const hm = hover !== null ? months[hover] : null;
  const tip = hm
    ? lines
        .map((l) => ({ l, p: l.points.find((p) => p.month === hm) }))
        .filter((r): r is { l: TrendSeries; p: TrendPoint } => !!r.p)
        .sort((a, b) => change(b.p, b.l.points[0]) - change(a.p, a.l.points[0]))
    : [];
  const tipLeft = hover !== null ? x(hover) / w : 0;

  return (
    <div class="price-chart trend-chart" ref={box}>
      {lines.length >= 2 && (
        <ul class="chart-legend">
          {lines.map((l) => (
            <li key={l.key}>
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
            aria-label={label}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
          >
            <g class="chart-grid">
              {ticks.map((v) => (
                <g key={v} class={v === 0 ? 'is-zero' : ''}>
                  <line x1={PAD.left} x2={w - PAD.right} y1={y(v)} y2={y(v)} />
                  <text x={PAD.left - 6} y={y(v)} dy="0.32em" text-anchor="end">
                    {v === 0 ? '0 %' : pctText(v / 100)}
                  </text>
                </g>
              ))}
              {months.map((m, i) =>
                i % every === (months.length - 1) % every ? (
                  <text key={m} x={x(i)} y={H - 6} text-anchor="middle">
                    {new Intl.DateTimeFormat(locale(), { month: 'short', ...(i < every || m.endsWith('-01') ? { year: '2-digit' } : {}), timeZone: 'UTC' }).format(monthDate(m))}
                  </text>
                ) : null,
              )}
            </g>
            {hover !== null && <line class="chart-crosshair" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - PAD.bottom} />}
            {lines.map((l) => {
              const first = l.points[0];
              const d = l.points.map((p, i) => `${i ? 'L' : 'M'}${x(at(p.month)).toFixed(1)},${y(change(p, first) * 100).toFixed(1)}`).join('');
              return (
                <g key={l.key} class={`chart-series series-${l.slot}`}>
                  {l.points.length > 1 && <path d={d} />}
                  {l.points.map((p, i) => (
                    <circle
                      key={p.month}
                      cx={x(at(p.month))}
                      cy={y(change(p, first) * 100)}
                      r={hm === p.month ? 5 : p.n > 0 || i === 0 ? 3.5 : 2}
                      class={p.n > 0 || i === 0 ? '' : 'is-offer'}
                    />
                  ))}
                </g>
              );
            })}
          </svg>
        )}
        {hm && tip.length > 0 && (
          <div class={`chart-tip${tipLeft > 0.6 ? ' is-left' : ''}`} style={{ left: `${tipLeft * 100}%` }} role="status">
            <strong>{monthText(hm, true)}</strong>
            {tip.map(({ l, p }) => (
              <span key={l.key} class="chart-tip-row">
                <span class={`legend-swatch series-${l.slot}`} aria-hidden="true" />
                <span>{l.name}</span>
                <span class="chart-tip-value">{pctText(change(p, l.points[0]))}</span>
                <span class="muted small">{p.n ? tn('trends.compared', p.n) : t('trends.noNew')}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The same numbers as a table (the chart's table view). */
export function TrendTable({ series }: { series: TrendSeries[] }) {
  const months = [...new Set(series.flatMap((s) => s.points.map((p) => p.month)))].sort().reverse();
  return (
    <details class="trend-table">
      <summary>{t('trends.asTable')}</summary>
      <div class="table-wrap">
        <table class="price-table">
          <thead>
            <tr>
              <th scope="col">{t('trends.month')}</th>
              {series.map((s) => (
                <th scope="col" key={s.key} class="num">
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m}>
                <th scope="row">{monthText(m)}</th>
                {series.map((s) => {
                  const p = s.points.find((x) => x.month === m);
                  return (
                    <td key={s.key} class="num">
                      {p ? pctText(change(p, s.points[0])) : '–'}
                      {p?.n ? <span class="muted small"> ({formatNumber(p.n, 0)})</span> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
