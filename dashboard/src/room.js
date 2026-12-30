import * as ha from './ha.js';
import { $, $$, esc, fmt, sheet, toast } from './app.js';
import { icon } from './icons.js';
import { sensorName } from './labels.js';
import { airLevel } from './views/maison.js';
import { openLights } from './lights.js';

const fail = (e) => toast(e.message, { error: true, icon: 'x' });
const DOMAINS = ['light', 'switch', 'fan', 'climate', 'vacuum', 'media_player', 'cover', 'lock', 'binary_sensor', 'sensor', 'event'];
const ORDER = ['light', 'switch', 'fan', 'climate', 'vacuum', 'media_player', 'cover', 'lock', 'binary_sensor', 'sensor', 'event'];
// Integration noise that says nothing about the room (Meross/Tuya config, signal, Hue effects).
const NOISE = /_dnd$|do_not_disturb|permit_join|keyboard_focus|signal_strength|overtemp|_voltage$|_current$|_consumption$|effect_|power_on_behavior|_identify$/;
const TOGGLE = { light: 1, switch: 1, fan: 1 };

let reg = null, regAt = 0;
export async function registries() {
  if (reg && Date.now() - regAt < 3600e3) return reg;
  const [areas, ents, devs] = await Promise.all([
    ha.rpc({ type: 'config/area_registry/list' }),
    ha.rpc({ type: 'config/entity_registry/list_for_display' }),
    ha.rpc({ type: 'config/device_registry/list' }),
  ]);
  const dev = {};
  devs.forEach((d) => { dev[d.id] = d; });
  const area = {}, byId = {};
  areas.forEach((a) => { area[a.area_id] = a.name; });
  ents.entities.forEach((e) => { byId[e.ei] = e; });
  reg = { areas, ents: ents.entities, dev, area, byId };
  regAt = Date.now();
  return reg;
}

function devicesIn(r, areaIds) {
  const groups = {};
  r.ents.forEach((e) => {
    const d = e.di ? r.dev[e.di] : null;
    const area = e.ai || (d && d.area_id);
    if (areaIds.indexOf(area) < 0 || e.ec != null || NOISE.test(e.ei)) return;
    if (DOMAINS.indexOf(e.ei.split('.')[0]) < 0 || !ha.state(e.ei)) return;
    const key = e.di || e.ei;
    (groups[key] = groups[key] || { id: key, name: d ? d.name_by_user || d.name : null, model: d && [d.manufacturer, d.model].filter(Boolean).join(' '), list: [] }).list.push(e.ei);
  });
  return Object.keys(groups).map((k) => {
    const g = groups[k];
    g.list.sort((a, b) => ORDER.indexOf(a.split('.')[0]) - ORDER.indexOf(b.split('.')[0]));
    g.main = g.list.find((id) => TOGGLE[id.split('.')[0]] && !/^switch\..*(child_lock|night_mode|focus_mode|continuous)/.test(id)) || g.list.find((id) => /^(climate|vacuum|media_player|cover|lock)\./.test(id));
    if (!g.name) g.name = ha.attr(g.list[0], 'friendly_name');
    return g;
  }).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
const rank = (g) => (g.main ? ORDER.indexOf(g.main.split('.')[0]) : 50);

const agoText = (iso) => {
  const t = Date.parse(iso);
  if (isNaN(t)) return iso;
  const m = (Date.now() - t) / 60000;
  if (m < 0) return 'dans ' + fmt.mins(-m);
  if (m < 1) return 'à l’instant';
  if (m < 1440) return 'il y a ' + fmt.mins(m);
  const d = new Date(t);
  return fmt.rel(d) + ' à ' + fmt.time(d);
};
const BIN = {
  moisture: ['Fuite !', 'Sec'], smoke: ['Fumée !', 'RAS'], battery: ['Faible', 'OK'], problem: ['Défaut', 'OK'], door: ['Ouverte', 'Fermée'],
  window: ['Ouverte', 'Fermée'], opening: ['Ouvert', 'Fermé'], occupancy: ['Présence', 'Personne'], motion: ['Mouvement', 'Calme'], tamper: ['Manipulé', 'OK'],
};
const STATES = {
  on: 'Allumé', off: 'Éteint', docked: 'À la base', cleaning: 'Nettoyage', returning: 'Retour à la base', idle: 'Inactif', paused: 'En pause', error: 'Erreur',
  playing: 'Lecture', standby: 'Veille', open: 'Ouvert', closed: 'Fermé', locked: 'Verrouillé', unlocked: 'Déverrouillé', heat: 'Chauffe', cool: 'Froid', auto: 'Auto',
  unavailable: 'Indisponible', unknown: '–',
};
const bad = (id) => {
  const s = ha.state(id), dc = s.attributes.device_class;
  if (id.startsWith('binary_sensor.')) return s.state === 'on' && dc !== 'occupancy' && dc !== 'motion' && dc !== 'door' && dc !== 'opening' && dc !== 'window';
  if (dc === 'battery') return parseFloat(s.state) < 25;
  return s.state === 'unavailable' || s.state === 'error';
};

function value(id) {
  const s = ha.state(id), a = s.attributes, d = id.split('.')[0];
  if (d === 'binary_sensor') return (BIN[a.device_class] || ['Oui', 'Non'])[s.state === 'on' ? 0 : 1];
  if (d === 'event') return (a.event_type ? esc(String(a.event_type).replace(/_/g, ' ')) + ' · ' : '') + agoText(s.state);
  if (a.device_class === 'timestamp') return agoText(s.state);
  if (d === 'light' && s.state === 'on' && a.brightness != null) return 'Allumée · ' + Math.round(a.brightness / 2.55) + ' %';
  if (d === 'fan' && s.state === 'on' && a.percentage != null) return 'Allumé · ' + a.percentage + ' %';
  if (d === 'climate' && a.current_temperature != null) return (STATES[s.state] || esc(s.state)) + ' · ' + fmt.n(a.current_temperature, 1) + ' °C';
  if (d === 'media_player' && s.state === 'playing' && a.media_title) return 'Lecture · ' + esc(a.media_title);
  const n = parseFloat(s.state);
  if (!isNaN(n) && /^-?[\d.]+$/.test(s.state)) return fmt.n(n, Math.abs(n) < 10 && n % 1 ? 1 : 0) + (a.unit_of_measurement ? ' ' + esc(a.unit_of_measurement) : '');
  return STATES[s.state] || esc(s.state);
}

const label = (id, device) => esc(sensorName(String(ha.attr(id, 'friendly_name') || id), device));

function deviceHTML(g) {
  const up = g.list.filter((id) => ha.ok(id) && ha.val(id) !== 'unknown');
  if (!up.length) {
    return '<div class="rm-dev is-off"><div class="rm-dev-h"><div class="rm-dev-t"><b>' + esc(g.name) + '</b>' + (g.model ? '<small>' + esc(g.model) + '</small>' : '') +
      '</div><span class="rm-dev-v">Hors ligne</span></div></div>';
  }
  const main = g.main && up.indexOf(g.main) > -1 ? g.main : null, on = main && ha.val(main) === 'on';
  const rest = up.filter((id) => id !== main && !(id.startsWith('switch.') && main && main.startsWith('light.')));
  const warn = up.some(bad);
  return '<div class="rm-dev' + (on ? ' is-on' : '') + (warn ? ' is-warn' : '') + '">' +
    '<div class="rm-dev-h">' + (main && TOGGLE[main.split('.')[0]]
      ? '<button class="rm-tg' + (on ? ' is-on' : '') + '" data-tg="' + main + '">' + icon(main.startsWith('light.') ? 'bulb' : 'bolt', 20) + '</button>' : '') +
    '<div class="rm-dev-t"><b>' + esc(g.name) + '</b>' + (g.model ? '<small>' + esc(g.model) + '</small>' : '') + '</div>' +
    (main ? '<span class="rm-dev-v">' + value(main) + '</span>' : '') + '</div>' +
    (rest.length ? '<ul class="rm-ents">' + rest.map((id) => '<li class="' + (bad(id) ? 'is-bad' : '') + '"><span>' + label(id, g.name) + '</span><b>' + value(id) + '</b></li>').join('') + '</ul>' : '') +
    '</div>';
}

// ------------------------------------------------------------ 24 h history
const METRICS = [['temp', 'Température', '°', 1, '#7F77DD'], ['hum', 'Humidité', ' %', 0, '#378ADD'], ['co2', 'CO₂', ' ppm', 0, '#EF9F27'], ['pm', 'PM2.5', ' µg', 0, '#D4537E']];

function chart(pts, color, unit, digits) {
  if (pts.length < 2) return '<p class="empty">Pas d’historique.</p>';
  const w = 300, h = 70, t0 = Date.now() - 864e5;
  const vs = pts.map((p) => p[1]), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const xy = pts.map((p) => ((p[0] - t0) / 864e5 * w).toFixed(1) + ',' + (h - 6 - (p[1] - lo) / span * (h - 14)).toFixed(1));
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none"><polyline points="' + xy.join(' ') + '" style="stroke:' + color + '"/></svg>' +
    '<div class="rm-range"><span>min ' + fmt.n(lo, digits) + unit + '</span><span>max ' + fmt.n(hi, digits) + unit + '</span></div>';
}

async function historyHTML(room) {
  const ids = METRICS.map((m) => room[m[0]]).filter((id) => id && ha.ok(id));
  if (!ids.length) return '';
  const res = await ha.rpc({ type: 'history/history_during_period', start_time: new Date(Date.now() - 864e5).toISOString(), entity_ids: ids, minimal_response: true, no_attributes: true });
  return '<div class="rm-charts">' + METRICS.filter((m) => room[m[0]] && res[room[m[0]]]).map((m) => {
    const pts = res[room[m[0]]].map((p) => [p.lu * 1000, parseFloat(p.s)]).filter((p) => !isNaN(p[1]));
    return '<div class="rm-chart"><div class="sv-metric"><span>' + m[1] + ' · 24 h</span><b class="num">' + fmt.n(ha.num(room[m[0]]), m[3]) + m[2] + '</b></div>' + chart(pts, m[4], m[2], m[3]) + '</div>';
  }).join('') + '</div>';
}

// ------------------------------------------------------------ sheet
let live = null;

function topHTML(room) {
  const tile = (id, ic, text, cls) => (id && ha.ok(id) ? '<div class="rm-kpi ' + (cls || '') + '">' + icon(ic, 20) + '<b class="num">' + text + '</b></div>' : '');
  const co2 = room.co2 && ha.ok(room.co2) ? ha.num(room.co2) : null, lvl = co2 != null ? airLevel(co2) : null;
  return '<div class="rm-kpis">' + tile(room.temp, 'thermo', fmt.n(ha.num(room.temp), 1) + '°', 'rm-kpi--t') + tile(room.hum, 'drop', fmt.n(ha.num(room.hum)) + ' %') +
    (lvl ? '<div class="rm-kpi"><i class="co2p co2p--' + lvl.k + '">' + fmt.n(co2) + ' ppm</i><span>' + lvl.t + '</span></div>' : '') +
    tile(room.pm, 'sparkle', 'PM2.5 ' + fmt.n(ha.num(room.pm))) + '</div>';
}

const kind = (g) => (g.main && g.main.startsWith('light.') ? 'light' : g.main && g.main.startsWith('switch.') ? 'plug' : 'other');
const SECTIONS = [['light', 'Lumières', 'bulb'], ['plug', 'Prises', 'bolt'], ['other', 'Autres appareils', 'home']];

function devicesHTML(groups) {
  if (!groups.length) return '<p class="empty">Aucun appareil rattaché à cette pièce dans Home Assistant.</p>';
  return SECTIONS.map(([k, title, ic]) => {
    const list = groups.filter((g) => kind(g) === k);
    if (!list.length) return '';
    const on = list.filter((g) => g.main && ha.val(g.main) === 'on').length;
    const warns = list.filter((g) => g.list.some((id) => ha.ok(id) && bad(id))).length;
    return '<div class="label rm-l">' + icon(ic, 16) + title + ' · ' + list.length +
      (k !== 'other' ? ' <span class="rm-count">' + on + ' allumée' + (on > 1 ? 's' : '') + '</span>' : '') +
      (warns ? ' · <span class="rm-warn">' + warns + ' à surveiller</span>' : '') + '</div>' +
      '<div class="rm-devs">' + list.map(deviceHTML).join('') + '</div>';
  }).join('');
}

function bindDevices(el) {
  $$('[data-tg]', el).forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.tg;
    ha.call(id.split('.')[0], 'toggle', {}, { entity_id: id }).catch(fail);
  }));
}

export function openRoom(room) {
  sheet('<div class="label">' + icon('home', 18) + 'Pièce</div><div class="rm-head"><h2 class="sheet-h serif">' + esc(room.name) + '</h2>' +
    (room.light ? '<button class="chip" data-lights>' + icon('bulb', 18) + 'Réglages lumières</button>' : '') + '</div>' +
    '<div class="rm-top">' + topHTML(room) + '</div><div class="rm-hist"><p class="empty">Chargement de l’historique…</p></div><div class="rm-body"><p class="empty">Chargement…</p></div>', {
    cls: 'sheet--server sheet--room',
    onClose: () => { if (live) live(); live = null; },
    onMount: (el, close) => {
      const l = $('[data-lights]', el);
      if (l) l.addEventListener('click', () => { close(); openLights(room.light); });
      historyHTML(room).then((h) => { const x = $('.rm-hist', el); if (x) x.innerHTML = h; }).catch(() => { const x = $('.rm-hist', el); if (x) x.innerHTML = ''; });
      registries().then((r) => {
        const groups = devicesIn(r, room.areas || []);
        const ids = new Set(groups.flatMap((g) => g.list).concat([room.temp, room.hum, room.co2, room.pm].filter(Boolean)));
        const paint = () => {
          const b = $('.rm-body', el), t = $('.rm-top', el);
          if (!b) return;
          b.innerHTML = devicesHTML(groups);
          t.innerHTML = topHTML(room);
          bindDevices(b);
        };
        paint();
        let tm = null;
        live = ha.onChange((id) => { if (ids.has(id) && !tm) tm = setTimeout(() => { tm = null; paint(); }, 300); });
      }).catch((e) => { const b = $('.rm-body', el); if (b) b.innerHTML = '<p class="empty">Appareils indisponibles : ' + esc(e.message) + '</p>'; });
    },
  });
}

export function placeOf(r, id) {
  const e = r.byId[id];
  if (!e) return null;
  const d = e.di ? r.dev[e.di] : null;
  return { area: r.area[e.ai || (d && d.area_id)] || null, device: d ? d.name_by_user || d.name : null, category: e.ec, group: !!ha.attr(id, 'entity_id') };
}
