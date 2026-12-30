import * as ha from '../ha.js';
import { FEATURES } from '../config.js';
import { $, $$, esc, go, register, refresh, toast } from '../app.js';
import { icon } from '../icons.js';
import { kiosk, setSetting, settings } from '../settings.js';
import { chime } from '../alerts.js';
import { hideServices, showServices } from './services.js';
import { hidePhotoSettings, showPhotoSettings } from './photo-settings.js';
import { BUNDLE } from '../version.js';
import { tr } from '../i18n.js';

const THEMES = [
  ['papier', tr('Paper', 'Papier'), '#F2EEE6', '#111111'],
  ['lilas', tr('Lilac', 'Lilas'), '#EEEAF7', '#2A2140'],
  ['sauge', tr('Sage', 'Sauge'), '#E7EEE5', '#16241A'],
  ['sombre', tr('Dark', 'Sombre'), '#16151B', '#F2EEE6'],
  ['auto', 'Auto', 'linear-gradient(90deg,#F2EEE6 50%,#16151B 50%)', '#534AB7'],
];
const BRIGHTNESS = ['auto', 10, 25, 50, 75, 100];
const IDLE_HOME = [[30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min']];
const IDLE_AMBIENT = [[60, '1 min'], [180, '3 min'], [300, '5 min'], [600, '10 min'], [0, tr('Never', 'Jamais')]];
const NIGHT = [['dim', tr('Dimmed', 'Tamisé')], ['off', tr('Black screen', 'Écran noir')], ['none', tr('Disabled', 'Désactivé')]];

const seg = (key, options, fmt, columns = options.length) => '<div class="st-seg st-seg--' + columns + '">' + options.map((o) => {
  const v = Array.isArray(o) ? o[0] : o;
  const label = Array.isArray(o) ? o[1] : fmt(o);
  return '<button class="' + (settings[key] === v ? 'is-on' : '') + '" data-set="' + key + '" data-v="' + v + '">' + label + '</button>';
}).join('') + '</div>';

function stepper(key, min, max) {
  return '<div class="st-step"><button class="icon-btn" data-step="' + key + '" data-d="-1" data-min="' + min + '" data-max="' + max + '">' + icon('minus', 22) + '</button>' +
    '<b class="num">' + tr(settings[key] + ':00', settings[key] + ' h') + '</b>' +
    '<button class="icon-btn" data-step="' + key + '" data-d="1" data-min="' + min + '" data-max="' + max + '">' + icon('plus', 22) + '</button></div>';
}

function volumeHTML() {
  if (!kiosk.has('volume')) return '<p class="empty">' + tr('Only available on the frame.', 'Réglage disponible sur le cadre uniquement.') + '</p>';
  const v = kiosk.call('volume'), max = kiosk.call('maxVolume') || 8;
  const bars = [];
  for (let i = 1; i <= max; i++) bars.push('<i class="' + (i <= v ? 'is-on' : '') + '"></i>');
  return '<div class="st-vol"><button class="icon-btn" data-vol="-1">' + icon('minus', 22) + '</button><div class="st-bars">' + bars.join('') + '</div>' +
    '<button class="icon-btn" data-vol="1">' + icon('plus', 22) + '</button></div>';
}

const PAGES = [['general', 'sliders', tr('General', 'Général')], ['photos', 'photo', tr('Photos and iCloud', 'Photos et iCloud')], ['services', 'home', tr('Home and services', 'Maison et services')]].filter(([id]) => id !== 'photos' || FEATURES.photos);
let page = 'general';
const leave = () => { hidePhotoSettings(); hideServices(); };
export function openSettings(name) { page = name; go('settings'); }

function render(el) {
  el.innerHTML = '<div class="st-page">' + (PAGES.length > 1 ? '<div class="st-tabs" role="tablist">' + PAGES.map(([id, ic, label]) =>
    '<button role="tab" aria-selected="' + (page === id) + '" class="' + (page === id ? 'is-on' : '') + '" data-page="' + id + '">' + icon(ic, 20) + label + '</button>').join('') + '</div>' : '') + '<div class="st-body"></div></div>';
  $$('[data-page]', el).forEach((b) => b.addEventListener('click', () => { leave(); page = b.dataset.page; render(el); }));
  if (page === 'photos') showPhotoSettings($('.st-body', el)); else if (page === 'services') showServices($('.st-body', el)); else general($('.st-body', el));
}

function general(el) {
  const lux = kiosk.call('lux'), app = kiosk.call('appVersion');
  el.innerHTML = '<div class="settings">' +
    '<section class="card st-card st-theme"><div class="label">' + icon('sparkle', 18) + tr('Theme', 'Thème') + '</div><div class="st-themes">' +
    THEMES.map((t) => '<button class="st-sw' + (settings.theme === t[0] ? ' is-on' : '') + '" data-set="theme" data-v="' + t[0] + '">' +
      '<i style="background:' + t[2] + ';color:' + t[3] + '">Aa</i><span>' + t[1] + '</span></button>').join('') + '</div>' +
    '<p class="st-note">' + tr('Auto: light by day, dark from 19:00.', 'Auto : clair le jour, sombre à partir de 19 h.') + '</p></section>' +

    '<section class="card st-card"><div class="label">' + icon('sun', 18) + tr('Brightness', 'Luminosité') + '</div>' +
    seg('brightness', BRIGHTNESS, (b) => (b === 'auto' ? 'Auto' : tr(b + '%', b + ' %')), 3) +
    '<p class="st-note">' + (lux != null && lux >= 0 ? tr('Ambient light: ', 'Lumière ambiante : ') + Math.round(lux) + ' lux. ' : '') + tr('Auto follows the frame’s light sensor.', 'Auto suit le capteur de lumière du cadre.') + '</p></section>' +

    '<section class="card st-card"><div class="label">' + icon('vol', 18) + tr('Volume and alerts', 'Volume et alertes') + '</div>' + volumeHTML() +
    '<div class="st-row"><button class="chip' + (settings.alertSound ? ' is-on' : '') + '" data-toggle="alertSound">' + icon('bell', 20) + tr('Alert sound', 'Son des alertes') + '</button>' +
    '<button class="chip" data-test>' + icon('play', 18) + tr('Test', 'Tester') + '</button></div>' +
    '<p class="st-note">' + tr('Leaks, smoke and doors open for over 3 min.', 'Fuite, fumée et porte ouverte depuis plus de 3 min.') + '</p></section>' +

    '<section class="card st-card"><div class="label">' + icon('clock', 18) + tr('Standby', 'Veille') + '</div>' +
    '<div class="st-sub">' + tr('Return to Today', 'Retour à Aujourd’hui') + '</div>' + seg('idleHome', IDLE_HOME) +
    '<div class="st-sub">' + tr('Slideshow and clock', 'Diaporama et horloge') + '</div>' + seg('idleAmbient', IDLE_AMBIENT) +
    '<button class="chip st-wake' + (settings.autoWake ? ' is-on' : '') + '" data-toggle="autoWake">' + icon('person', 20) + tr('Auto wake', 'Réveil automatique') + '</button>' +
    '<p class="st-note">' + tr('Presence, front door, a light on or a brighter room.', 'Présence, porte d’entrée, lumière allumée ou pièce qui s’éclaire.') + '</p></section>' +

    '<section class="card st-card"><div class="label">' + icon('moon', 18) + tr('Night and day', 'Nuit et moments') + '</div>' + seg('nightMode', NIGHT) +
    '<div class="st-night"><div><div class="st-sub">' + tr('Night from', 'Nuit de') + '</div>' + stepper('nightStart', 18, 23) + '</div>' +
    '<div><div class="st-sub">' + tr('to', 'à') + '</div>' + stepper('nightEnd', 5, 10) + '</div>' +
    '<div><div class="st-sub">' + tr('Morning at', 'Matin dès') + '</div>' + stepper('morningStart', 4, 9) + '</div>' +
    '<div><div class="st-sub">' + tr('Day at', 'Journée dès') + '</div>' + stepper('dayStart', 7, 12) + '</div>' +
    '<div><div class="st-sub">' + tr('Tomorrow at', 'Demain dès') + '</div>' + stepper('tomorrowStart', 17, 23) + '</div></div></section>' +

    '<section class="card st-card st-about"><div class="label">' + icon('home', 18) + tr('About', 'À propos') + '</div>' +
    '<ul><li><span>Home Assistant</span><b class="hs-v hs-v--' + (ha.isConnected() ? 'ok">' + tr('connected', 'connecté') : 'bad">' + tr('disconnected', 'déconnecté')) + '</b></li>' +
    '<li><span>Version</span><b>' + (BUNDLE.match(/index-([\w-]+)\.js/) || [0, '–'])[1] + '</b></li>' +
    (app ? '<li><span>' + tr('App', 'Application') + '</span><b>' + esc(app) + '</b></li>' : '') + '</ul>' +
    (kiosk.has('openSetup') ? '<div class="st-acts"><button class="btn btn--solid" data-reload>' + icon('undo', 20) + tr('Reload', 'Recharger') + '</button><button class="btn" data-setup>' + icon('home', 20) + tr('Change server', 'Changer de serveur') + '</button></div>'
      : '<button class="btn btn--solid" data-reload>' + icon('undo', 20) + tr('Reload', 'Recharger') + '</button>') + '</section>' +
    '</div>';
  bind(el);
}

function bind(el) {
  $$('[data-set]', el).forEach((b) => b.addEventListener('click', () => {
    const raw = b.dataset.v;
    setSetting(b.dataset.set, /^\d+$/.test(raw) ? parseInt(raw, 10) : raw);
    refresh('settings');
  }));
  $$('[data-step]', el).forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.step;
    setSetting(k, Math.max(+b.dataset.min, Math.min(+b.dataset.max, settings[k] + parseInt(b.dataset.d, 10))));
    refresh('settings');
  }));
  $$('[data-toggle]', el).forEach((b) => b.addEventListener('click', () => { setSetting(b.dataset.toggle, !settings[b.dataset.toggle]); refresh('settings'); }));
  $$('[data-vol]', el).forEach((b) => b.addEventListener('click', () => {
    kiosk.call('setVolume', (kiosk.call('volume') || 0) + parseInt(b.dataset.vol, 10));
    refresh('settings');
    chime(false);
  }));
  const t = el.querySelector('[data-test]');
  if (t) t.addEventListener('click', () => { if (!settings.alertSound) toast(tr('Alert sound is off', 'Le son des alertes est coupé'), { icon: 'bell' }); else chime(true); });
  const r = el.querySelector('[data-reload]');
  if (r) r.addEventListener('click', () => location.replace(location.pathname + '?t=' + Date.now()));
  const s = el.querySelector('[data-setup]');
  if (s) s.addEventListener('click', () => kiosk.call('openSetup'));
}

register('settings', { show: render, update: (el) => { if (page === 'general') render(el); }, hide: () => { leave(); page = 'general'; } });
