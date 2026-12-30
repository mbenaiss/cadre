import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { median, projectDay, unusualDay, usualRest } from '../src/energy-projection.js';

// A week of Linky days: ~200 W at night, a dinner bump from 18 h, ~6.6 kWh a day.
const PROFILE = [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.35, 0.3, 0.35, 0.4, 0.35, 0.4, 0.35, 0.3, 0.3, 0.3, 0.3, 0.5, 0.45, 0.4, 0.3, 0.25, 0.2];
const DAY_KWH = PROFILE.reduce((a, c) => a + c, 0);

function week(endDay = 23) {
  const days = [], hours = [];
  for (let d = endDay - 7; d < endDay; d++) {
    days.push({ start: +new Date(2026, 10, d), change: DAY_KWH });
    PROFILE.forEach((c, h) => hours.push({ start: +new Date(2026, 10, d, h), change: c }));
  }
  return { days, hours };
}

test('median of odd and even lists', () => {
  assert.equal(median([6.99, 5.36, 8.63]), 6.99);
  assert.equal(median([5.73, 7.76, 6.03, 6.58]), (6.03 + 6.58) / 2);
  assert.equal(median([]), null);
});

test('usual rest of day prorates the current hour', () => {
  const { days, hours } = week();
  const rest = usualRest(new Date(2026, 10, 23, 18, 30), days, hours);
  const expected = 0.5 / 2 + 0.45 + 0.4 + 0.3 + 0.25 + 0.2;
  assert.ok(Math.abs(rest - expected) < 1e-9);
});

test('a midday oven peak is not extrapolated to midnight', () => {
  const { days, hours } = week();
  // 5.5 kWh at 12:30 after an oven + washing machine morning: linear extrapolation would say 10.6 kWh.
  const p = projectDay(5.5, new Date(2026, 10, 23, 12, 30), days, hours);
  assert.ok(Math.abs(p.projected - (5.5 + 3.85)) < 1e-9, `projected ${p.projected}`);
  assert.equal(unusualDay(5.5, new Date(2026, 10, 23, 12, 30), days, hours), null);
});

test('a genuinely heavy day still raises the alert with its usual baseline', () => {
  const { days, hours } = week();
  const odd = unusualDay(9, new Date(2026, 10, 23, 18, 45), days, hours);
  assert.ok(odd);
  assert.ok(Math.abs(odd.usual - DAY_KWH) < 1e-9);
  assert.ok(Math.abs(odd.projected - (9 + 1.725)) < 1e-9, `projected ${odd.projected}`);
});

test('falls back to a linear projection without hourly statistics', () => {
  const { days } = week();
  const p = projectDay(3, new Date(2026, 10, 23, 12, 0), days, []);
  assert.equal(p.projected, 6);
});

test('no verdict before 6 h or with fewer than 4 reference days', () => {
  const { days, hours } = week();
  assert.equal(unusualDay(5, new Date(2026, 10, 23, 5, 50), days, hours), null);
  assert.equal(unusualDay(9, new Date(2026, 10, 23, 12, 0), days.slice(-3), hours), null);
});

test('days missing most of their hourly statistics are ignored', () => {
  const { days, hours } = week();
  const holed = hours.filter((h) => new Date(h.start).getDate() !== 22 || new Date(h.start).getHours() < 4);
  const rest = usualRest(new Date(2026, 10, 23, 20, 0), days, holed);
  assert.ok(Math.abs(rest - (0.4 + 0.3 + 0.25 + 0.2)) < 1e-9);
});
