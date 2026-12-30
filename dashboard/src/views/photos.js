import * as ha from '../ha.js';
import { FEATURES, WEATHER } from '../config.js';
import { $, $$, esc, fmt, cap, go, on, register, resetIdle, setMode, isNightHour, sheet, toast } from '../app.js';
import { icon, weatherIcon } from '../icons.js';
import { cond } from '../data.js';
import { hub, photoUrl } from '../hub.js';
import { setSetting, settings } from '../settings.js';
import { byMonth, caption, slidesFor } from '../slides.js';
import { STATES } from '../icloud.js';
import { sourceName } from '../labels.js';
import { openSettings } from './settings.js';
import { BUNDLE } from '../version.js';
import { many, tr } from '../i18n.js';

let list = [];
// Without photos the slideshow is a clock.
async function loadList() { list = FEATURES.photos ? await hub('/photos') : []; return list; }

// ------------------------------------------------------------ ambient slideshow
const LIST_MS = 10 * 60 * 1000;
const FADE_MS = 1200;
const SIZE = { full: 'full', duo: 'half', story: 'half' };
let active = false, timer = null, slides = [], idx = 0, listAt = 0, current = null, upcoming = null, run = 0;
let shownCount = 0;

const prefs = () => ({ order: settings.photoOrder, layout: settings.photoLayout, pinned: settings.photoPinned });

function clockHTML(cls) {
  const n = new Date();
  let w = '';
  if (ha.ok(WEATHER)) {
    const s = ha.state(WEATHER);
    w = weatherIcon(cond(s.state)[1], 32) + '<b class="num">' + Math.round(s.attributes.temperature) + '°</b>';
  }
  return '<div class="' + cls + '"><div class="amb-time num">' + fmt.time(n) + '</div>' +
    '<div class="amb-date"><span>' + cap(fmt.long(n)) + '</span>' + w + '</div></div>';
}
function drawClock() {
  $$('.amb-clock', $('#ambient')).forEach((el) => { el.innerHTML = clockHTML('amb-now'); });
}

// The next slide is fetched and decoded while the current one is on screen, so the fade never waits.
async function prepare(slide) {
  const el = document.createElement('div');
  el.className = 'amb-slide amb-slide--' + slide.kind;
  const urls = [];
  const c = caption(slide.photos, new Date());
  const info = settings.photoInfo;
  const t0 = performance.now();
  try { for (const p of slide.photos) urls.push(await photoUrl(p.name, SIZE[slide.kind])); } catch (e) { urls.forEach((u) => URL.revokeObjectURL(u)); throw e; }
  const t1 = performance.now();
  const imgs = urls.map((u) => { const i = new Image(); i.src = u; return i; });
  await Promise.all(imgs.map((i) => i.decode()));
  const t2 = performance.now();
  imgs.forEach((i) => el.appendChild(i));
  if (slide.kind === 'story' && info !== 'none') {
    el.insertAdjacentHTML('beforeend', '<div class="amb-story">' + (info === 'all' ? '<div class="amb-when"><h2 class="serif">' + esc(c.title || c.date) + '</h2>' + (c.title ? '<p>' + esc(c.date) + '</p>' : '') + '</div>' : '<span></span>') + '<div class="amb-clock"></div></div>');
  } else if (info !== 'none') {
    el.insertAdjacentHTML('beforeend', '<div class="amb-shade"></div><div class="amb-clock"></div>' +
      (info === 'all' ? '<div class="amb-cap">' + (c.title ? '<b class="serif">' + esc(c.title) + '</b>' : '') + '<span>' + esc(c.date) + '</span></div>' : ''));
  }
  return { slide, el, urls, fetchMs: t1 - t0, decodeMs: t2 - t1 };
}
function discard() { if (upcoming) upcoming.then(drop); upcoming = null; }
function drop(s) { if (s) { s.el.remove(); s.urls.forEach((u) => URL.revokeObjectURL(u)); } }

// On stage a slide is all but invisible: its pixels reach the GPU now rather than during the fade,
// which stalled the frame for 0.7 s.
function stage(s) {
  // Already there: writing the time again would repaint the slide just as it fades in.
  if (s.el.parentNode) return;
  $('.amb-stack').appendChild(s.el);
  drawClock();
}

function prepareNext() {
  if (slides.length < 2) return;
  const slide = slides[idx % slides.length];
  const mine = run;
  upcoming = prepare(slide).then((s) => {
    if (mine !== run) { drop(s); return null; }
    stage(s);
    return s;
  }).catch((e) => { console.warn('slide: ' + e.message); return null; });
}

function measure(s) {
  shownCount++;
  if (shownCount !== 3 && shownCount % 10) return;
  let frames = 0, worst = 0, last = performance.now();
  const start = last;
  const tick = (t) => {
    frames++;
    worst = Math.max(worst, t - last);
    last = t;
    if (t - start < FADE_MS) { requestAnimationFrame(tick); return; }
    hub('/frame/perf', {
      bundle: BUNDLE, slides: shownCount, fetchMs: Math.round(s.fetchMs), decodeMs: Math.round(s.decodeMs),
      fps: Math.round(frames / ((t - start) / 1000)), worstFrameMs: Math.round(worst),
    }).catch(() => {});
  };
  requestAnimationFrame(tick);
}

function present(s) {
  const old = current;
  current = s;
  stage(s);
  if (!old || !settings.photoFade) { s.el.classList.add('is-in', 'is-cut'); drop(old); return; }
  s.el.getBoundingClientRect();
  s.el.classList.add('is-in');
  measure(s);
  setTimeout(() => drop(old), FADE_MS + 100);
}

async function step() {
  if (!active) return;
  const mine = run;
  if (Date.now() - listAt > LIST_MS) await reload().catch(() => {});
  if (mine !== run || !active) return;
  // A single slide (fixed photo) stays as it is.
  const still = current && !upcoming && slides.length === 1 && current.slide === slides[0];
  const s = still ? null : upcoming ? await upcoming : slides.length ? await prepare(slides[idx % slides.length]).catch(() => null) : null;
  if (mine !== run || !active) { drop(s); return; }
  upcoming = null;
  idx++;
  if (idx >= slides.length && slides.length > 1) { idx = 0; slides = slidesFor(list, prefs(), new Date()); }
  if (s) { $('#ambient').classList.add('has-photos'); present(s); }
  // Not during the fade: the processor has no room for both.
  const mineNext = run;
  setTimeout(() => { if (mineNext === run && active) prepareNext(); }, FADE_MS + 500);
  clearTimeout(timer);
  timer = setTimeout(step, s || !slides.length ? settings.photoSeconds * 1000 : still ? 60000 : 5000);
}

async function reload() {
  const before = list.map((p) => p.name).join();
  listAt = Date.now();
  await loadList();
  if (before === list.map((p) => p.name).join() && slides.length) return;
  slides = slidesFor(list, prefs(), new Date());
  idx = 0;
  discard();
}

export async function startAmbient() {
  if (active) return;
  active = true;
  run++;
  leave();
  slides = []; idx = 0; listAt = 0; shownCount = 0;
  const el = $('#ambient');
  el.innerHTML = '<div class="amb-stack"></div><div class="amb-alone amb-clock"></div>';
  el.classList.add('is-on');
  el.classList.remove('has-photos');
  el.classList.toggle('is-night', isNightHour());
  setMode('ambient');
  drawClock();
  step();
}
export function stopAmbient() {
  if (!active) return;
  active = false;
  run++;
  clearTimeout(timer);
  const el = $('#ambient');
  el.classList.remove('is-on');
  drop(current);
  discard();
  current = null;
  el.innerHTML = '';
  setMode(isNightHour() ? 'night' : 'day');
  resetIdle();
  go('today');
}
on('ambient', startAmbient);
on('minute', () => { if (active) drawClock(); });

// ------------------------------------------------------------ gallery view
let thumbs = [], observer = null, visit = 0, album = '';
function leave() {
  visit++;
  if (observer) observer.disconnect();
  observer = null;
  thumbs.forEach((u) => URL.revokeObjectURL(u));
  thumbs = [];
}
const albumKey = (p) => p.library + '/' + p.album;

async function render(el) {
  leave();
  const mine = visit;
  el.innerHTML = '<div class="photos"><div class="ph-head"><div><h2 class="serif ph-h">Photos</h2><p class="ph-sync"></p></div>' +
    '<div class="ph-acts"><button class="btn" data-settings>' + icon('sliders', 20) + tr('Adjust', 'Régler') + '</button><button class="btn btn--solid" data-show>' + icon('play', 20) + tr('Slideshow', 'Diaporama') + '</button></div></div>' +
    '<div class="ph-body"></div></div>';
  $('[data-show]', el).addEventListener('click', startAmbient);
  $('[data-settings]', el).addEventListener('click', () => openSettings('photos'));
  const [photos, st] = await Promise.all([loadList().catch(() => null), hub('/icloud/state').catch((e) => ({ state: e.code, sources: [] }))]);
  if (mine !== visit) return;
  if (!photos) { $('.ph-h', el).textContent = tr('Photos unreachable', 'Photos injoignables'); return; }
  $('.ph-h', el).textContent = photos.length ? many(photos.length, 'photo', 'photos', 'photo', 'photos') : tr('No photos', 'Aucune photo');
  const s = STATES[st.state] || STATES.error;
  $('.ph-sync', el).innerHTML = icon(s.icon, 22) + '<span>' + s.text(st) + '</span>';
  $('.ph-sync', el).classList.toggle('is-bad', !!s.bad);
  if (photos.length) gallery(el, mine);
  else $('.ph-body', el).innerHTML = '<div class="ph-empty"><b class="serif">' + tr('Choose what the frame shows', 'Choisis ce que le cadre affiche') + '</b><p>' + tr('In settings, tick one or more iCloud albums, or your favourites. The photos arrive here, then play when nobody is touching the screen.', 'Dans les réglages, coche un ou plusieurs albums iCloud, ou tes favoris. Les photos arrivent ici puis défilent quand personne ne touche l’écran.') + '</p>' +
    '<button class="btn btn--solid" data-pick>' + icon('photo', 20) + tr('Choose albums', 'Choisir les albums') + '</button></div>';
  const pick = $('[data-pick]', el);
  if (pick) pick.addEventListener('click', () => openSettings('photos'));
}

function gallery(el, mine) {
  const albums = [...new Map(list.map((p) => [albumKey(p), p])).entries()];
  if (!albums.some(([k]) => k === album)) album = '';
  const shown = album ? list.filter((p) => albumKey(p) === album) : list;
  $('.ph-body', el).innerHTML = (albums.length > 1 ? '<div class="chips ph-albums"><button class="chip' + (album ? '' : ' is-on') + '" data-album="">' + tr('All', 'Toutes') + '</button>' +
    albums.map(([k, p]) => '<button class="chip' + (k === album ? ' is-on' : '') + '" data-album="' + esc(k) + '">' + esc(sourceName(p)) + '</button>').join('') + '</div>' : '') +
    '<div class="ph-scroll">' + byMonth(shown).map((g) => '<h3 class="serif">' + g.title + '<small>' + many(g.photos.length, 'photo', 'photos', 'photo', 'photos') + '</small></h3><div class="ph-row">' +
      g.photos.map((p) => '<button class="ph-item' + (settings.photoOrder === 'fixed' && settings.photoPinned === p.name ? ' is-pinned' : '') + '" data-name="' + p.name + '" aria-label="' + tr('Photo from ', 'Photo du ') + fmt.long(new Date(p.taken)) + '" style="flex:' + (p.w / p.h).toFixed(3) + ' 1 ' + Math.round(200 * p.w / p.h) + 'px;max-width:' + Math.round(300 * p.w / p.h) + 'px"></button>').join('') + '</div>').join('') + '</div>';
  $$('[data-album]', el).forEach((b) => b.addEventListener('click', () => { album = b.dataset.album; leave(); gallery(el, visit); }));
  // Only what is near the screen is fetched: an album can hold hundreds of photos.
  observer = new IntersectionObserver((entries) => entries.filter((e) => e.isIntersecting).forEach((e) => {
    observer.unobserve(e.target);
    photoUrl(e.target.dataset.name, 'thumb').then((u) => {
      if (mine !== visit && !e.target.isConnected) { URL.revokeObjectURL(u); return; }
      thumbs.push(u);
      e.target.style.backgroundImage = 'url(' + u + ')';
    }).catch(() => {});
  }), { root: $('.ph-scroll', el), rootMargin: '300px' });
  $$('.ph-item', el).forEach((b) => { observer.observe(b); b.addEventListener('click', () => detail(list.find((p) => p.name === b.dataset.name))); });
}

function detail(p) {
  const pinned = settings.photoOrder === 'fixed' && settings.photoPinned === p.name;
  let url = null;
  sheet('<div class="ph-view"></div><h2 class="serif sheet-h">' + cap(fmt.long(new Date(p.taken))) + ' ' + new Date(p.taken).getFullYear() + '</h2><p class="ph-from">' + esc(sourceName(p)) + tr('. To remove it from the frame, take it out of the album on the iPhone.', '. Pour la retirer du cadre, enlève-la de l’album sur l’iPhone.') + '</p>' +
    '<div class="sheet-actions"><button class="btn btn--solid" data-pin>' + icon('pin', 20) + (pinned ? tr('Resume slideshow', 'Reprendre le diaporama') : tr('Pin this photo', 'Garder en image fixe')) + '</button></div>', {
    onClose: () => { if (url) URL.revokeObjectURL(url); },
    onMount: (box, close) => {
      photoUrl(p.name, 'half').then((u) => { url = u; const v = $('.ph-view', box); if (v) v.style.backgroundImage = 'url(' + u + ')'; else URL.revokeObjectURL(u); }).catch(() => {});
      $('[data-pin]', box).addEventListener('click', () => {
        setSetting('photoPinned', pinned ? '' : p.name);
        setSetting('photoOrder', pinned ? 'random' : 'fixed');
        close();
        toast(pinned ? tr('Slideshow resumed', 'Le diaporama reprend') : tr('This photo now stays on when idle', 'Cette photo reste affichée en veille'), { icon: 'photo' });
        go('photos');
      });
    },
  });
}

register('photos', { show: render, update() {}, hide: leave });

export function bindAmbient() {
  $('#ambient').addEventListener('pointerdown', (e) => { e.stopPropagation(); stopAmbient(); });
}
