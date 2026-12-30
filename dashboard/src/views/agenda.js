import * as ha from '../ha.js';
import { $, $$, addDays, cap, dayStart, esc, fmt, on, refresh, register, sameDay, sheet, toast } from '../app.js';
import { REMINDERS } from '../config.js';
import { icon } from '../icons.js';
import { bareTitle, shortTime } from '../labels.js';
import { calendarsLoaded, events, fetchRange } from '../data.js';
import { LISTS, addItem, completeItem, dueDate, dueOn, items } from '../lists.js';
import { tr } from '../i18n.js';

const MOIS_COURT = tr(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']);

const fail = (e) => toast(e.message, { error: true, icon: 'x' });

// ------------------------------------------------------------ calendar state
const MOIS = tr(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']);
const JOURS = tr(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.']);
const HOUR_START = 7, HOUR_END = 23;

let mode = 'month';
let cursor = dayStart(new Date());
let selected = dayStart(new Date());
const cache = {};
let stale = false;

const mondayOf = (d) => { const x = dayStart(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
function range() {
  if (mode === 'week') { const s = mondayOf(cursor); return [s, addDays(s, 7)]; }
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const s = mondayOf(first);
  return [s, addDays(s, 42)];
}
const keyOf = (r) => mode + r[0].toISOString();

// Fetched per visible range, refreshed when the calendars reload.
async function loadRange(force) {
  const r = range(), k = keyOf(r);
  if (cache[k] && !force) return;
  stale = false;
  try { cache[k] = await fetchRange(r[0], r[1]); } catch (e) { cache[k] = []; }
  refresh('agenda');
}
// The next 45 days are already in memory: shown at once while the full range loads.
function visibleEvents() { return cache[keyOf(range())] || (calendarsLoaded() ? events : null); }
function eventsFor(day) {
  const s = dayStart(day), e = addDays(s, 1);
  return (visibleEvents() || []).filter((ev) => ev.start < e && ev.end > s).sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
}

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
}

function headerHTML() {
  const [s] = range();
  let title;
  if (mode === 'month') title = MOIS[cursor.getMonth()] + ' ' + cursor.getFullYear();
  else {
    const e = addDays(s, 6);
    title = s.getMonth() === e.getMonth() ? tr(s.getDate() + ' to ' + e.getDate() + ' ' + MOIS[e.getMonth()], s.getDate() + ' au ' + e.getDate() + ' ' + MOIS[e.getMonth()].toLowerCase())
      : s.getDate() + ' ' + MOIS_COURT[s.getMonth()] + tr(' to ', ' au ') + e.getDate() + ' ' + MOIS_COURT[e.getMonth()];
  }
  return '<div class="cal-head"><h2 class="serif cal-title">' + title + '</h2>' +
    '<div class="cal-nav"><button class="icon-btn" data-nav="-1" aria-label="' + tr('Previous', 'Précédent') + '">' + icon('left', 22) + '</button>' +
    '<button class="chip" data-nav="0">' + tr('Today', 'Aujourd’hui') + '</button>' +
    '<button class="icon-btn" data-nav="1" aria-label="' + tr('Next', 'Suivant') + '">' + icon('right', 22) + '</button></div>' +
    '<div class="st-seg cal-mode"><button class="' + (mode === 'month' ? 'is-on' : '') + '" data-mode="month">' + tr('Month', 'Mois') + '</button>' +
    '<button class="' + (mode === 'week' ? 'is-on' : '') + '" data-mode="week">' + tr('Week', 'Semaine') + '</button></div></div>';
}

// ------------------------------------------------------------ month grid
function monthHTML() {
  const [s] = range(), today = dayStart(new Date());
  const head = JOURS.map((j) => '<div class="mo-dow">' + j + '</div>').join('');
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(s, i);
    const evs = eventsFor(d), todos = dueOn(d, sameDay(d, today));
    const pills = evs.map((e) => '<i class="mo-ev' + (e.allDay ? ' is-all' : '') + '" style="background:' + (e.allDay ? e.cal.color : rgba(e.cal.color, 0.16)) + ';--c:' + e.cal.color + '">' +
      (e.allDay ? '' : '<u>' + shortTime(e.start) + '</u> ') + esc(bareTitle(e.title)) + '</i>')
      .concat(todos.map((t) => '<i class="mo-ev is-todo">' + esc(t.summary) + '</i>'));
    const shown = pills.slice(0, 3).join('') + (pills.length > 3 ? '<em>+ ' + (pills.length - 3) + '</em>' : '');
    cells.push('<button class="mo-day' + (d.getMonth() !== cursor.getMonth() ? ' is-out' : '') + (sameDay(d, today) ? ' is-today' : '') +
      (sameDay(d, selected) ? ' is-sel' : '') + ([0, 6].indexOf(d.getDay()) > -1 ? ' is-weekend' : '') + '" data-day="' + d.getTime() + '">' +
      '<span class="mo-n num">' + d.getDate() + '</span>' + shown + '</button>');
  }
  return '<div class="mo-grid">' + head + cells.join('') + '</div>';
}

// ------------------------------------------------------------ week time grid
function weekHTML() {
  const [s] = range(), today = dayStart(new Date());
  const hours = HOUR_END - HOUR_START;
  const days = [];
  for (let i = 0; i < 7; i++) days.push(addDays(s, i));
  const head = '<div class="wk2-corner"></div>' + days.map((d, i) => '<button class="wk2-dh' + (sameDay(d, today) ? ' is-today' : '') + (sameDay(d, selected) ? ' is-sel' : '') + '" data-day="' + d.getTime() + '">' +
    JOURS[i] + ' <b class="num">' + d.getDate() + '</b></button>').join('');
  const allDay = '<div class="wk2-lab">' + tr('All day', 'Journée') + '</div>' + days.map((d) => '<div class="wk2-all">' +
    eventsFor(d).filter((e) => e.allDay).map((e) => '<i style="background:' + e.cal.color + '">' + esc(e.title) + '</i>').join('') +
    dueOn(d, sameDay(d, today)).map((t) => '<i class="is-todo">' + esc(t.summary) + '</i>').join('') + '</div>').join('');
  const lines = [];
  for (let h = HOUR_START; h <= HOUR_END; h++) lines.push('<div class="wk2-line" style="top:' + ((h - HOUR_START) / hours * 100) + '%"><span>' + tr(String(h).padStart(2, '0') + ':00', h + ' h') + '</span></div>');
  const now = new Date();
  const cols = days.map((d) => {
    const evs = eventsFor(d).filter((e) => !e.allDay).map((e) => {
      const st = Math.max(HOUR_START * 60, sameDay(e.start, d) ? e.start.getHours() * 60 + e.start.getMinutes() : 0);
      const en = Math.min(HOUR_END * 60, sameDay(e.end, d) ? e.end.getHours() * 60 + e.end.getMinutes() : 24 * 60);
      if (en <= st) return '';
      const top = (st - HOUR_START * 60) / (hours * 60) * 100, h = Math.max(4, (en - st) / (hours * 60) * 100);
      return '<i class="wk2-ev" style="top:' + top + '%;height:' + h + '%;background:' + rgba(e.cal.color, 0.18) + ';--c:' + e.cal.color + '"><b>' + esc(bareTitle(e.title)) + '</b><span>' + fmt.time(e.start) + '</span></i>';
    }).join('');
    const nowLine = sameDay(d, today) && now.getHours() >= HOUR_START && now.getHours() < HOUR_END
      ? '<div class="wk2-now" style="top:' + ((now.getHours() * 60 + now.getMinutes() - HOUR_START * 60) / (hours * 60) * 100) + '%"></div>' : '';
    return '<div class="wk2-col' + (sameDay(d, today) ? ' is-today' : '') + '">' + evs + nowLine + '</div>';
  }).join('');
  return '<div class="wk2"><div class="wk2-head">' + head + '</div><div class="wk2-allrow">' + allDay + '</div>' +
    '<div class="wk2-body"><div class="wk2-lines">' + lines.join('') + '</div><div class="wk2-gutter"></div>' + cols + '</div></div>';
}

// ------------------------------------------------------------ selected day
function dayHTML() {
  const today = dayStart(new Date());
  const evs = eventsFor(selected), todos = dueOn(selected, sameDay(selected, today));
  const rows = evs.map((e) => '<li><i style="background:' + e.cal.color + '"></i><div><b>' + esc(e.title) + '</b><span>' +
    (e.allDay ? tr('All day', 'Toute la journée') : fmt.time(e.start) + tr(' to ', ' à ') + fmt.time(e.end)) + ' · ' + esc(e.cal.name) + '</span></div></li>').join('') +
    todos.map((t) => '<li><button class="m-check" data-done-r="' + esc(t.uid) + '" aria-label="' + tr('Done', 'Fait') + '"></button><div><b>' + esc(t.summary) + '</b><span>' + tr('Reminder', 'Rappel') + '</span></div></li>').join('');
  return '<div class="card ag-dayc"><div class="label">' + icon('calendar', 16) + cap(fmt.rel(selected)) + (sameDay(selected, today) || fmt.rel(selected).indexOf(' ') > -1 ? '' : ' · ' + fmt.long(selected)) + '</div>' +
    (rows ? '<ul class="ag-day">' + rows + '</ul>' : '<p class="empty">' + (visibleEvents() ? tr('Nothing planned.', 'Rien de prévu.') : tr('Loading…', 'Chargement…')) + '</p>') + '</div>';
}

// ------------------------------------------------------------ to-do lists (Rappels, Courses)
let listTab = LISTS.length ? LISTS[0].id : '';

function dueLabel(due) {
  if (!due) return '';
  const d = dueDate(due);
  const late = d < new Date(new Date().setHours(0, 0, 0, 0));
  return '<em class="' + (late ? 'is-late' : '') + '">' + (late ? tr('overdue · ', 'en retard · ') : '') + fmt.rel(d) + '</em>';
}

// Fullscreen kiosk: the keyboard covers the bottom half, so typing happens in a sheet at the top.
function openAdd() {
  const list = LISTS.filter((l) => l.id === listTab)[0];
  sheet('<div class="label">' + icon(list.icon, 18) + list.name + '</div><h2 class="sheet-h serif">' + tr('Add', 'Ajouter') + '</h2>' +
    '<form class="m-ladd"><input type="text" placeholder="' + (list.id === REMINDERS ? tr('Call the paediatrician…', 'Appeler le pédiatre…') : tr('Milk, bread…', 'Lait, pain…')) + '" autocomplete="off">' +
    '<button type="submit" aria-label="' + tr('Add', 'Ajouter') + '">' + icon('plus', 24) + '</button></form>', {
    cls: 'sheet--top',
    onMount: (box, close) => {
      const input = $('input', box);
      $('form', box).addEventListener('submit', (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (!v) return;
        input.value = '';
        addItem(listTab, v).then(() => toast(tr('Added to ' + list.name + ': ', 'Ajouté à ' + list.name + ' : ') + esc(v), { icon: 'check' })).catch(fail);
      });
      setTimeout(() => input.focus(), 50);
    },
  });
}

function listsCard() {
  const avail = LISTS.filter((l) => ha.ok(l.id));
  if (!avail.length) return '';
  if (!avail.some((l) => l.id === listTab)) listTab = avail[0].id;
  const tabs = avail.map((l) => '<button class="' + (l.id === listTab ? 'is-on' : '') + '" data-ltab="' + l.id + '">' + icon(l.icon, 16) + l.name +
    ((items[l.id] || []).length ? ' <b>' + items[l.id].length + '</b>' : '') + '</button>').join('');
  const list = items[listTab] || [];
  const rows = list.map((i) => '<li><button class="m-check" data-done="' + esc(i.uid) + '" aria-label="' + tr('Done', 'Fait') + '"></button><span>' + esc(i.summary) + '</span>' + dueLabel(i.due) + '</li>').join('');
  return '<div class="card m-lists ag-lists"><div class="m-ltabs">' + tabs + '</div>' +
    (rows ? '<ul class="m-litems">' + rows + '</ul>' : '<div class="m-empty">' + icon('check', 30) + '<p>' + tr('Nothing to do', 'Rien à faire') + '</p></div>') +
    '<button class="m-ladd-btn" data-ladd>' + icon('plus', 20) + tr('Add', 'Ajouter') + '</button></div>';
}


function render(el) {
  const loaded = visibleEvents();
  if (stale || !cache[keyOf(range())]) loadRange(stale);
  el.innerHTML = '<div class="agenda"><div class="card ag-cal">' + headerHTML() +
    (loaded ? (mode === 'month' ? monthHTML() : weekHTML()) : '<p class="empty">' + tr('Loading…', 'Chargement…') + '</p>') + '</div>' +
    '<div class="ag-side">' + dayHTML() + listsCard() + '</div></div>';
  $$('[data-mode]', el).forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; cursor = selected; refresh('agenda'); }));
  $$('[data-nav]', el).forEach((b) => b.addEventListener('click', () => {
    const n = parseInt(b.dataset.nav, 10);
    if (n === 0) { cursor = dayStart(new Date()); selected = cursor; }
    else if (mode === 'month') cursor = new Date(cursor.getFullYear(), cursor.getMonth() + n, 1);
    else cursor = addDays(cursor, 7 * n);
    refresh('agenda');
  }));
  $$('[data-day]', el).forEach((b) => b.addEventListener('click', () => { selected = new Date(+b.dataset.day); refresh('agenda'); }));
  $$('[data-ltab]', el).forEach((b) => b.addEventListener('click', () => { listTab = b.dataset.ltab; refresh('agenda'); }));
  $$('[data-done]', el).forEach((b) => b.addEventListener('click', () => {
    b.classList.add('is-on');
    completeItem(listTab, b.dataset.done).then(() => toast(tr('Done', 'C’est fait'), { icon: 'check' })).catch(fail);
  }));
  $$('[data-done-r]', el).forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    b.classList.add('is-on');
    completeItem(REMINDERS, b.dataset.doneR).then(() => toast(tr('Done', 'C’est fait'), { icon: 'check' })).catch(fail);
  }));
  const add = $('[data-ladd]', el);
  if (add) add.addEventListener('click', openAdd);
}

let pending = false;
function schedule() {
  if (pending) return;
  pending = true;
  setTimeout(() => { pending = false; refresh('agenda'); }, 300);
}
on('lists', schedule);
on('calendar', () => { const shown = keyOf(range()); Object.keys(cache).forEach((k) => { if (k !== shown) delete cache[k]; }); stale = true; schedule(); });
on('minute', (n) => { if (n.getHours() === 0 && n.getMinutes() === 0) schedule(); });

register('agenda', { show: render, update: render });
