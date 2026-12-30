import { LOCALE, tr } from './i18n.js';
import { icon } from './icons.js';
import { isNightHour, settings } from './settings.js';

export const $ = (s, r) => (r || document).querySelector(s);
export const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const DAYS = tr(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']);
const MONTHS = tr(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']);
const pad = (n) => (n < 10 ? '0' : '') + n;
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const fmt = {
  time: (d) => pad(d.getHours()) + ':' + pad(d.getMinutes()),
  hour: (d) => tr(fmt.time(d), d.getHours() + ' h' + (d.getMinutes() ? ' ' + pad(d.getMinutes()) : '')),
  day: (d) => DAYS[d.getDay()],
  dayShort: (d) => DAYS[d.getDay()].slice(0, 3) + tr('', '.'),
  month: (d) => MONTHS[d.getMonth()],
  date: (d) => d.getDate() === 1 ? tr('1', '1er') : String(d.getDate()),
  long: (d) => DAYS[d.getDay()] + ' ' + fmt.date(d) + ' ' + MONTHS[d.getMonth()],
  mins: (m) => {
    m = Math.max(0, Math.round(m));
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    return h + ' h' + (r ? ' ' + pad(r) : '');
  },
  rel: (d) => {
    const diff = Math.round((dayStart(d) - dayStart(new Date())) / 864e5);
    if (diff === 0) return tr('today', 'aujourd’hui');
    if (diff === 1) return tr('tomorrow', 'demain');
    if (diff === -1) return tr('yesterday', 'hier');
    if (diff > 1 && diff < 7) return DAYS[d.getDay()];
    return fmt.long(d);
  },
  n: (v, digits) => v == null ? '–' : v.toLocaleString(LOCALE, { minimumFractionDigits: digits || 0, maximumFractionDigits: digits || 0 }),
};
export function dayStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
export { isNightHour };

// ------------------------------------------------------------ events
const handlers = {};
export function on(e, fn) { (handlers[e] = handlers[e] || []).push(fn); }
export function emit(e, a) { (handlers[e] || []).forEach((fn) => fn(a)); }

// ------------------------------------------------------------ router
const views = {};
export let current = null;
export function register(name, view) { views[name] = view; }
export function go(name) {
  if (!views[name]) name = 'today';
  if (current && current !== name && views[current].hide) views[current].hide();
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === name));
  $$('.rail-item').forEach((b) => b.classList.toggle('is-active', b.dataset.go === name));
  current = name;
  views[name].show($('#view-' + name));
}
export function refresh(name) {
  // Hidden behind the slideshow, which renders the view again when it ends.
  if (mode === 'ambient') return;
  if (name && name !== current) return;
  if (current && views[current].update) views[current].update($('#view-' + current));
  else if (current) views[current].show($('#view-' + current));
}

// ------------------------------------------------------------ toasts
let toastTimer;
export function toast(html, opts) {
  opts = opts || {};
  const box = $('#toasts');
  clearTimeout(toastTimer);
  box.innerHTML = '<div class="toast' + (opts.error ? ' toast--error' : '') + '">' + (opts.icon ? icon(opts.icon, 26) : '') + '<span>' + html + '</span></div>';
  toastTimer = setTimeout(() => { box.innerHTML = ''; }, opts.ms || 4000);
}

// ------------------------------------------------------------ sheets
export function sheet(html, opts) {
  opts = opts || {};
  const layer = $('#sheetLayer');
  layer.innerHTML = '<div class="sheet-scrim"></div><div class="sheet ' + (opts.cls || '') + '">' +
    '<button class="sheet-x" data-close aria-label="' + tr('Close', 'Fermer') + '">' + icon('x', 28) + '</button>' + html + '</div>';
  layer.classList.add('is-open');
  const close = () => { layer.classList.remove('is-open'); layer.innerHTML = ''; if (opts.onClose) opts.onClose(); };
  $('.sheet-scrim', layer).addEventListener('click', close);
  $$('[data-close]', layer).forEach((b) => b.addEventListener('click', close));
  if (opts.onMount) opts.onMount($('.sheet', layer), close);
  return close;
}
export function closeSheet() { const l = $('#sheetLayer'); l.classList.remove('is-open'); l.innerHTML = ''; }

// ------------------------------------------------------------ banners (one per key)
const banners = {};
export function banner(key, opts) {
  if (banners[key]) return;
  const b = document.createElement('div');
  b.className = 'banner';
  b.innerHTML = icon(opts.icon || 'bell', 30) + '<div class="banner-text"><b>' + opts.title + '</b><span>' + (opts.sub || '') + '</span></div>' +
    '<button class="banner-btn" data-x>OK</button>';
  $('#banners').appendChild(b);
  banners[key] = b;
  $('[data-x]', b).onclick = () => clearBanner(key);
}
export function clearBanner(key) { if (banners[key]) { banners[key].remove(); delete banners[key]; } }

// ------------------------------------------------------------ full-screen alert
let takeoverKey = null;
const acked = {};
export function takeover(key, opts) {
  if (acked[key] || takeoverKey === key) return;
  takeoverKey = key;
  closeSheet();
  setMode('day');
  const el = $('#takeover');
  el.innerHTML = '<div class="tk"><div class="tk-icon">' + icon(opts.icon, 88) + '</div>' +
    '<div class="label label--light">' + tr('Alert', 'Alerte') + ' · ' + fmt.time(new Date()) + '</div>' +
    '<h1 class="tk-huge">' + opts.title + '</h1><p class="tk-sub">' + opts.sub + '</p>' +
    '<div><button class="tk-btn" data-ack>' + icon('check', 30) + '<span>' + tr('Got it', 'J’ai vu') + '</span></button></div></div>';
  el.classList.add('is-open');
  $('[data-ack]', el).onclick = () => { acked[key] = true; closeTakeover(); };
}
export function clearTakeover(key) {
  delete acked[key];
  if (takeoverKey === key) closeTakeover();
}
function closeTakeover() { takeoverKey = null; const el = $('#takeover'); el.classList.remove('is-open'); el.innerHTML = ''; }

// ------------------------------------------------------------ press-and-hold (destructive actions)
export function hold(el, ms, done) {
  let t = null;
  el.addEventListener('pointerdown', () => { el.classList.add('is-holding'); t = setTimeout(() => { t = null; el.classList.remove('is-holding'); done(); }, ms); });
  const cancel = () => { if (t) { clearTimeout(t); t = null; el.classList.remove('is-holding'); } };
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((e) => el.addEventListener(e, cancel));
}

// ------------------------------------------------------------ modes: day / night / ambient (photos)
export let mode = 'day';
export function setMode(m) {
  if (mode === m) return;
  mode = m;
  $('#stage').dataset.mode = m;
  emit('mode', m);
}

/** Repeats `fn`, except behind the slideshow: what was skipped runs once when it ends. */
export function every(ms, fn) {
  let late = false;
  setInterval(() => { if (mode === 'ambient') late = true; else fn(); }, ms);
  on('mode', (m) => { if (late && m !== 'ambient') { late = false; fn(); } });
}

let idleSec = 0;
export function resetIdle() { idleSec = 0; }
function idleTick() {
  idleSec++;
  if ($('#takeover').classList.contains('is-open')) return;
  if (idleSec === settings.idleHome && current !== 'today' && current !== 'agent' && current !== 'settings') { closeSheet(); go('today'); }
  if (settings.idleAmbient && idleSec === settings.idleAmbient && current !== 'agent' && current !== 'settings') { closeSheet(); emit('ambient'); }
  if (mode !== 'ambient') setMode(isNightHour() ? 'night' : 'day');
}

// ------------------------------------------------------------ stage scaling (desktop preview only)
function fit() {
  const s = Math.min(window.innerWidth / 1280, window.innerHeight / 800);
  $('#stage').style.transform = Math.abs(s - 1) < 0.01 ? '' : 'scale(' + s + ')';
}

let lastMin = -1;
function tick() {
  const n = new Date();
  if (n.getMinutes() !== lastMin) {
    lastMin = n.getMinutes();
    $('#railClock b').textContent = fmt.time(n);
    emit('minute', n);
  }
  idleTick();
}

export function fitStage() {
  fit();
  window.addEventListener('resize', fit);
}

export function start() {
  $('#rail').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-go]');
    if (b) go(b.dataset.go);
  });
  document.addEventListener('pointerdown', resetIdle, true);
  go('today');
  tick();
  setInterval(tick, 1000);
}
