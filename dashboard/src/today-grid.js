// The Aujourd'hui grid when some of its blocks do not exist: the ones that remain share the room.
const TOP = 232, SMALL = 150;
// Halves of the three usual columns, so that two blocks can also split the width evenly.
const COLUMNS = [.56, .56, .5, .5, .46, .46].map((f) => 'minmax(0, ' + f + 'fr)').join(' ');
const across = (n, name) => Array(n).fill(name);

/**
 * has: { weather, agenda, air, ctrl, music, modes }, « music » and « modes » being the two small slots.
 * Returns null when nothing is missing: the stylesheet already describes that grid.
 */
export function todayGrid(has) {
  if (['weather', 'agenda', 'air', 'ctrl', 'music', 'modes'].every((k) => has[k])) return null;
  const share = (names, n) => names.filter((k) => has[k]).flatMap((k, i, all) => across(n / all.length, k));
  const rows = [], heights = [];
  const add = (height, cells) => { rows.push(cells); heights.push(height); };
  const FILL = 'minmax(0, 1fr)';

  add(TOP + 'px', has.weather ? ['clock', 'clock', 'weather', 'weather', 'status', 'status'] : across(4, 'clock').concat(across(2, 'status')));
  const big = share(['air', 'ctrl'], has.agenda ? 4 : 6), small = share(['music', 'modes'], has.agenda ? 4 : 6);
  const side = has.agenda ? across(2, 'agenda') : [];
  if (big.length) {
    add(FILL, side.concat(big));
    if (small.length) add(SMALL + 'px', side.concat(small));
  } else if (has.agenda) {
    const slots = ['music', 'modes'].filter((k) => has[k]);
    if (slots.length) slots.forEach((k) => add(FILL, across(4, 'agenda').concat(across(2, k))));
    else add(FILL, across(6, 'agenda'));
  } else if (small.length) add(FILL, small);
  return { columns: COLUMNS, rows: heights.join(' '), areas: rows.map((r) => '"' + r.join(' ') + '"').join(' ') };
}
