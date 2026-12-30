import { expect, test } from 'bun:test';
import { todayGrid } from '../src/today-grid.js';

const KEYS = ['weather', 'agenda', 'air', 'ctrl', 'music', 'modes'];
const all = Object.fromEntries(KEYS.map((k) => [k, true]));

test('nothing missing: the stylesheet decides', () => {
  expect(todayGrid(all)).toBeNull();
});

test('every combination is a valid grid: rectangles, no hole, no block forgotten', () => {
  for (let bits = 0; bits < 63; bits++) {
    const has = Object.fromEntries(KEYS.map((k, i) => [k, !!(bits >> i & 1)]));
    const g = todayGrid(has), rows = g.areas.match(/[^"]+/g).filter((r) => r.trim()).map((r) => r.split(' '));
    expect(rows.every((r) => r.length === 6)).toBe(true);
    expect(g.rows.match(/minmax\([^)]*\)|\S+/g)).toHaveLength(rows.length);
    const names = new Set(rows.flat());
    expect([...names].sort()).toEqual(['clock', 'status', ...KEYS.filter((k) => has[k])].sort());
    for (const name of names) {
      const cells = rows.flatMap((r, y) => r.flatMap((c, x) => (c === name ? [[x, y]] : [])));
      const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
      expect(cells).toHaveLength((Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1));
    }
  }
});

test('without weather the clock takes its place', () => {
  expect(todayGrid({ ...all, weather: false }).areas).toStartWith('"clock clock clock clock status status"');
});
