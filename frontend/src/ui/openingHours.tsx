import { minute } from '../data/clock';
import { clockTime, openState, placeClock, sameHours, weekOf, type Week } from '../domain/openingHours';
import type { PlaceInfo } from '../domain/places';
import { lt, t } from '../i18n';
import { Icon } from './icons';

/** Words for hoursText(): the form shows and reads them. */
export const hoursWords = () => ({ days: t('open.days').split(' '), closed: t('open.closedWord'), always: t('open.always') });

/** Closing within this many minutes is "closes soon". */
const SOON_MIN = 60;

type Kind = 'open' | 'soon' | 'closed';

/** The place's state now, with texts for the card (short) and the detail page. */
function status(week: Week, timeZone: string | undefined, now: Date): { kind: Kind; short: string; long: string; today: number } {
  const clock = placeClock(now, timeZone);
  const s = openState(week, clock);
  const days = t('open.days').split(' ');
  if (s.open) {
    if (s.inMin === null) return { kind: 'open', short: t('open.always'), long: t('open.always'), today: clock.day };
    const time = clockTime(s.at!.min);
    const text = s.inMin <= SOON_MIN ? t('open.closesSoon', { time }) : t('open.untilTime', { time });
    return { kind: s.inMin <= SOON_MIN ? 'soon' : 'open', short: text, long: text, today: clock.day };
  }
  const ahead = Math.floor((clock.min + (s.inMin ?? 0)) / 1440);
  const time = clockTime(s.at!.min);
  const when = ahead === 0 ? time : ahead === 1 ? t('open.tomorrow', { time }) : t('open.weekday', { day: days[s.at!.day], time });
  return { kind: 'closed', short: ahead === 0 ? t('open.opensAt', { time }) : t('open.closed'), long: t('open.closedOpens', { when }), today: clock.day };
}

/** "Open until 22:00" on a place card; nothing when the hours are not known. */
export function OpenMark({ info }: { info: PlaceInfo }) {
  if (!info.opening) return null;
  const s = status(info.opening, info.timeZone, minute.value);
  return <span class={`open-mark is-${s.kind}`}>{s.short}</span>;
}

const deviceZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return '';
  }
})();

/** Detail page: open now or not, the week (folded), and notes such as "kitchen until 21:30". */
export function OpeningHours({ info }: { info: PlaceInfo }) {
  const p = info.place;
  const note = lt(p.hours);
  const week = info.opening;
  if (!week) {
    return note ? (
      <p class="hours">
        <Icon name="clock" size={16} /> <span>{note}</span>
      </p>
    ) : null;
  }
  const s = status(week, info.timeZone, minute.value);
  const days = t('open.days').split(' ');
  const showNote = note && !sameHours(weekOf(undefined, p.hours), week); // older places: the note is the hours
  return (
    <>
      <details class="hours-box">
        <summary class="hours">
          <Icon name="clock" size={16} /> <span class={`open-mark is-${s.kind}`}>{s.long}</span>
        </summary>
        <table class="hours-week">
          <caption class="visually-hidden">{t('open.week')}</caption>
          <tbody>
            {week.map((spans, d) => (
              <tr key={d} class={d === s.today ? 'is-today' : undefined}>
                <th scope="row">{days[d]}</th>
                <td>{spans.length ? spans.map(([a, b]) => `${clockTime(a)}–${clockTime(b)}`).join(', ') : t('open.closedWord')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {info.timeZone && deviceZone && info.timeZone !== deviceZone && (
          <p class="muted small">{t('open.localTime', { zone: info.timeZone.split('/').pop()!.replace(/_/g, ' ') })}</p>
        )}
      </details>
      {showNote && <p class="hours-note muted small">{note}</p>}
    </>
  );
}
