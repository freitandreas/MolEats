import { describe, expect, it } from 'vitest';
import { clock, findTimers, stepIngredients } from './domain/cooking';

const secs = (text: string) => findTimers(text).map((t) => t.seconds);

describe('timers in steps', () => {
  it('finds minutes, hours and seconds in English and German', () => {
    expect(secs('Simmer for 10 min, then rest 5 minutes.')).toEqual([600, 300]);
    expect(secs('10 Min. köcheln, dann 1 Std. ruhen lassen.')).toEqual([600, 3600]);
    expect(secs('Blanch for 30 seconds.')).toEqual([30]);
    expect(secs('30 Sekunden blanchieren')).toEqual([30]);
    expect(secs('Bake 1.5 hours')).toEqual([5400]);
    expect(secs('1,5 Stunden backen')).toEqual([5400]);
    expect(secs('Bake 1½ hours')).toEqual([5400]);
  });
  it('uses the lower end of a range and keeps the words', () => {
    const [t] = findTimers('Fry for 5–7 minutes until golden.');
    expect(t.seconds).toBe(300);
    expect(t.text).toBe('5–7 minutes');
    expect(secs('10-12 Minuten garen')).toEqual([600]);
    expect(secs('10 bis 12 Minuten')).toEqual([600]);
  });
  it('joins hours and minutes', () => {
    const [t] = findTimers('Braise 1 h 20 min.');
    expect(t.seconds).toBe(4800);
    expect(t.text).toBe('1 h 20 min.'); // the dot of "Min." stays with it
    expect(secs('1 Stunde und 15 Minuten schmoren')).toEqual([4500]);
  });
  it('knows words for common durations', () => {
    expect(secs('Let it rest for half an hour.')).toEqual([1800]);
    expect(secs('Eine halbe Stunde ziehen lassen.')).toEqual([1800]);
  });
  it('ignores things that are not durations', () => {
    expect(secs('Add 2 small onions and 3 handfuls of spinach.')).toEqual([]);
    expect(secs('Use a 20 cm pan at 180 °C.')).toEqual([]);
    expect(secs('Serve with 2 slices of bread.')).toEqual([]);
  });
});

describe('ingredients per step', () => {
  const names = ['Olive oil', 'Spring onions', 'Tofu, firm', 'Soy sauce', 'Rice'];
  it('matches whole names and the head word', () => {
    expect(stepIngredients('Heat the oil and fry the tofu.', names)).toEqual([0, 2]);
    expect(stepIngredients('Add the soy sauce and the spring onion.', names)).toEqual([1, 3]);
    expect(stepIngredients('Serve over rice.', names)).toEqual([4]);
    expect(stepIngredients('Let it cool.', names)).toEqual([]);
  });
  it('works with German plurals', () => {
    expect(stepIngredients('Die Zwiebeln anbraten.', ['Zwiebel', 'Karotten'])).toEqual([0]);
  });
});

describe('clock', () => {
  it('formats a countdown', () => {
    expect(clock(545)).toBe('9:05');
    expect(clock(3750)).toBe('1:02:30');
    expect(clock(-3)).toBe('0:00');
  });
});
