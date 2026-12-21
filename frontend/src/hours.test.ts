import { describe, expect, it } from 'vitest';
import { formatHours, hoursText, normalizeHours, openState, parseHours, placeClock, sameHours, timeZoneOf } from './domain/openingHours';

const EN = { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], closed: 'closed', always: 'Open 24/7' };
const DE = { days: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'], closed: 'geschlossen', always: 'Rund um die Uhr' };

describe('opening hours', () => {
  it('reads the stored form and writes it back the same', () => {
    for (const s of ['Tu-Su 11:30-22:00; Mo off', 'Mo-Fr 11:30-14:30,17:30-22:00; Sa 17:30-23:00; Su off', '24/7', 'Mo,We,Fr 10:00-12:00; Tu,Th,Sa,Su off']) {
      expect(normalizeHours(s)).toBe(s);
    }
  });

  it('reads OpenStreetMap values', () => {
    expect(normalizeHours('Mo-Sa 10:00-20:00; Su,PH off')).toBe('Mo-Sa 10:00-20:00; Su off');
    expect(normalizeHours('Tu-Su 17:00-01:00')).toBe('Tu-Su 17:00-01:00; Mo off');
    expect(normalizeHours('Mo-Th,Su 11:00-23:00; Fr,Sa 11:00-24:00')).toBe('Mo-Th,Su 11:00-23:00; Fr,Sa 11:00-24:00');
    expect(normalizeHours('Mo-Su 10:00-22:00; We off')).toBe('Mo,Tu,Th-Su 10:00-22:00; We off');
    expect(normalizeHours('Mo-Fr 08:00-12:00, We 14:00-18:00')).toBe('Mo,Tu,Th,Fr 08:00-12:00; We 08:00-12:00,14:00-18:00; Sa,Su off');
  });

  it('reads what people write in English and German', () => {
    const cases: [string, string][] = [
      ['Tue–Sun 11:30–22:00, closed Mon', 'Tu-Su 11:30-22:00; Mo off'],
      ['Di–So 11:30–22:00, Mo Ruhetag', 'Tu-Su 11:30-22:00; Mo off'],
      ['Mo–Fr 11.30–14.30 und 17.30–22 Uhr, Sa 17–23 Uhr, Sonn- und Feiertage geschlossen', 'Mo-Fr 11:30-14:30,17:30-22:00; Sa 17:00-23:00; Su off'],
      ['Montag bis Freitag von 11 bis 22 Uhr', 'Mo-Fr 11:00-22:00; Sa,Su off'],
      ['Öffnungszeiten: täglich 11–23 Uhr', 'Mo-Su 11:00-23:00'],
      ['Daily 11am–10pm', 'Mo-Su 11:00-22:00'],
      ['Mon-Fri 11.30am-2.30pm & 5-10pm; closed on Sundays and public holidays', 'Mo-Fr 11:30-14:30,17:00-22:00; Sa,Su off'],
      ['Mon–Thu 11:00–23:00, Fri–Sat 11:00–00:00, Sun 12:00–22:00', 'Mo-Th 11:00-23:00; Fr,Sa 11:00-24:00; Su 12:00-22:00'],
      ['Open 24 hours', '24/7'],
      ['rund um die Uhr geöffnet', '24/7'],
      ['Fr, Sa 18:00–02:00', 'Fr,Sa 18:00-02:00; Mo-Th,Su off'],
      ['11–22 Uhr täglich', 'Mo-Su 11:00-22:00'],
      ['Weekdays 8-18, weekends 10-16', 'Mo-Fr 08:00-18:00; Sa,Su 10:00-16:00'],
    ];
    for (const [text, stored] of cases) expect(normalizeHours(text), text).toBe(stored);
  });

  it('gives up rather than guessing', () => {
    for (const s of ['Kitchen until 21:30', 'Mo-Fr ab 18 Uhr', 'Mo-Fr 18:00+', 'Jan-Mar Mo-Fr 10:00-16:00', 'sunrise-sunset', 'Mo-Su off', '', 'Mo-Fr', '12.12.2026 closed', 'Mo-Fr 25:00-26:00', 'Mo-Fr 10:00-10:00'])
      expect(parseHours(s), s).toBeNull();
  });

  it('writes a text that reads back the same, in both languages', () => {
    const w = parseHours('Tu-Su 11:30-14:30,17:30-22:00; Mo off')!;
    expect(hoursText(w, EN)).toBe('Tue–Sun 11:30–14:30, 17:30–22:00; Mon closed');
    expect(hoursText(w, DE)).toBe('Di–So 11:30–14:30, 17:30–22:00; Mo geschlossen');
    expect(formatHours(parseHours(hoursText(w, EN))!)).toBe(formatHours(w));
    expect(formatHours(parseHours(hoursText(w, DE))!)).toBe(formatHours(w));
    expect(formatHours(parseHours(hoursText(parseHours('24/7')!, DE))!)).toBe('24/7');
    expect(sameHours(w, parseHours('Di–So 11:30–14:30 & 17:30–22 Uhr; Mo Ruhetag'))).toBe(true);
  });

  it('knows whether a place is open and when that changes', () => {
    const w = parseHours('Tu-Su 11:30-14:30,17:30-22:00; Fr,Sa 17:30-02:00')!;
    const at = (day: number, h: number, m = 0) => openState(w, { day, min: h * 60 + m });
    expect(at(1, 12)).toEqual({ open: true, inMin: 150, at: { day: 1, min: 870 } });
    expect(at(1, 15)).toEqual({ open: false, inMin: 150, at: { day: 1, min: 1050 } });
    expect(at(0, 12)).toEqual({ open: false, inMin: 23 * 60 + 30, at: { day: 1, min: 690 } }); // Monday: opens Tuesday
    expect(at(5, 1)).toEqual({ open: true, inMin: 60, at: { day: 5, min: 120 } }); // Friday night runs into Saturday
    expect(at(5, 23).open).toBe(true); // Saturday evening
    expect(at(6, 23).open).toBe(false); // Sunday closes at 22:00
    expect(at(0, 1)).toEqual({ open: false, inMin: 1380 + 690, at: { day: 1, min: 690 } });
  });

  it('is always open with 24/7, and finds the next week', () => {
    expect(openState(parseHours('24/7')!, { day: 3, min: 600 })).toEqual({ open: true, inMin: null, at: null });
    expect(openState(parseHours('Mo-Su 00:00-24:00')!, { day: 6, min: 1439 })).toEqual({ open: true, inMin: null, at: null });
    const mon = parseHours('Mo 10:00-12:00')!;
    expect(openState(mon, { day: 0, min: 13 * 60 })).toEqual({ open: false, inMin: 7 * 1440 - 180, at: { day: 0, min: 600 } });
  });

  it('reads the clock in the place’s time zone', () => {
    const d = new Date('2026-12-21T22:30:00Z'); // a Monday
    expect(placeClock(d, 'Europe/Vienna')).toEqual({ day: 0, min: 23 * 60 + 30 });
    expect(placeClock(d, 'Asia/Tokyo')).toEqual({ day: 1, min: 7 * 60 + 30 });
    expect(placeClock(d, 'Not/AZone').min).toBeGreaterThanOrEqual(0);
    expect(timeZoneOf('at')).toBe('Europe/Vienna');
    expect(timeZoneOf('US')).toBeUndefined();
  });
});
