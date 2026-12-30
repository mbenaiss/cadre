import * as ha from './ha.js';
import { $, $$, esc, fmt, sheet, toast } from './app.js';
import { icon } from './icons.js';
import { sensorName } from './labels.js';
import { airLevel } from './views/maison.js';
import { openLights } from './lights.js';
import { many, tr } from './i18n.js';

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
  if (m < 0) return tr('in ', 'dans ') + fmt.mins(-m);
  if (m < 1) return tr('just now', 'à l’instant');
  if (m < 1440) return tr(fmt.mins(m) + ' ago', 'il y a ' + fmt.mins(m));
  const d = new Date(t);
  return fmt.rel(d) + tr(' at ', ' à ') + fmt.time(d);
};
const BIN = {
  moisture: [tr('Leak!', 'Fuite !'), tr('Dry', 'Sec')], smoke: [tr('Smoke!', 'Fumée !'), tr('Clear', 'RAS')], battery: [tr('Low', 'Faible'), 'OK'], problem: [tr('Fault', 'Défaut'), 'OK'], door: [tr('Open', 'Ouverte'), tr('Closed', 'Fermée')],
  window: [tr('Open', 'Ouverte'), tr('Closed', 'Fermée')], opening: [tr('Open', 'Ouvert'), tr('Closed', 'Fermé')], occupancy: [tr('Occupied', 'Présence'), tr('Empty', 'Personne')], motion: [tr('Motion', 'Mouvement'), tr('Still', 'Calme')], tamper: [tr('Tampered', 'Manipulé'), 'OK'],
};
const STATES = {
  on: tr('On', 'Allumé'), off: tr('Off', 'Éteint'), docked: tr('Docked', 'À la base'), cleaning: tr('Cleaning', 'Nettoyage'), returning: tr('Returning', 'Retour à la base'), idle: tr('Idle', 'Inactif'), paused: tr('Paused', 'En pause'), error: tr('Error', 'Erreur'),
  playing: tr('Playing', 'Lecture'), standby: tr('Standby', 'Veille'), open: tr('Open', 'Ouvert'), closed: tr('Closed', 'Fermé'), locked: tr('Locked', 'Verrouillé'), unlocked: tr('Unlocked', 'Déverrouillé'), heat: tr('Heating', 'Chauffe'), cool: tr('Cooling', 'Froid'), auto: 'Auto',
  unavailable: tr('Unavailable', 'Indisponible'), unknown: '–',
};
const bad = (id) => {
  const s = ha.state(id), dc = s.attributes.device_class;
  if (id.startsWith('binary_sensor.')) return s.state === 'on' && dc !== 'occupancy' && dc !== 'motion' && dc !== 'door' && dc !== 'opening' && dc !== 'window';
  if (dc === 'battery') return parseFloat(s.state) < 25;
  return s.state === 'unavailable' || s.state === 'error';
};

function value(id) {
  const s = ha.state(id), a = s.attributes, d = id.split('.')[0];
  if (d === 'binary_sensor') return (BIN[a.device_class] || [tr('Yes', 'Oui'), tr('No', 'Non')])[s.state === 'on' ? 0 : 1];
  if (d === 'event') return (a.event_type ? esc(String(a.event_type).replace(/_/g, ' ')) + ' · ' : '') + agoText(s.state);
  if (a.device_class === 'timestamp') return agoText(s.state);
  if (d === 'light' && s.state === 'on' && a.brightness != null) return tr('On · ', 'Allumée · ') + Math.round(a.brightness / 2.55) + tr('%', ' %');
  if (d === 'fan' && s.state === 'on' && a.percentage != null) return tr('On · ', 'Allumé · ') + a.percentage + tr('%', ' %');
  if (d === 'climate' && a.current_temperature != null) return (STATES[s.state] || esc(s.state)) + ' · ' + fmt.n(a.current_temperature, 1) + ' °C';
  if (d === 'media_player' && s.state === 'playing' && a.media_title) return tr('Playing · ', 'Lecture · ') + esc(a.media_title);
  const n = parseFloat(s.state);
  if (!isNaN(n) && /^-?[\d.]+$/.test(s.state)) return fmt.n(n, Math.abs(n) < 10 && n % 1 ? 1 : 0) + (a.unit_of_measurement ? ' ' + esc(a.unit_of_measurement) : '');
  return STATES[s.state] || esc(s.state);
}

const label = (id, device) => esc(sensorName(String(ha.attr(id, 'friendly_name') || id), device));

function deviceHTML(g) {
  const up = g.list.filter((id) => ha.ok(id) && ha.val(id) !== 'unknown');
  if (!up.length) {
    return '<div class="rm-dev is-off"><div class="rm-dev-h"><div class="rm-dev-t"><b>' + esc(g.name) + '</b>' + (g.model ? '<small>' + esc(g.model) + '</small>' : '') +
      '</div><span class="rm-dev-v">' + tr('Offline', 'Hors ligne') + '</span></div></div>';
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
const METRICS = [['temp', tr('Temperature', 'Température'), '°', 1, '#7F77DD'], ['hum', tr('Humidity', 'Humidité'), tr('%', ' %'), 0, '#378ADD'], ['co2', 'CO₂', ' ppm', 0, '#EF9F27'], ['pm', 'PM2.5', ' µg', 0, '#D4537E']];

function chart(pts, color, unit, digits) {
  if (pts.length < 2) return '<p class="empty">' + tr('No history.', 'Pas d’historique.') + '</p>';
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
  return '<div class="rm-kpis">' + tile(room.temp, 'thermo', fmt.n(ha.num(room.temp), 1) + '°', 'rm-kpi--t') + tile(room.hum, 'drop', fmt.n(ha.num(room.hum)) + tr('%', ' %')) +
    (lvl ? '<div class="rm-kpi"><i class="co2p co2p--' + lvl.k + '">' + fmt.n(co2) + ' ppm</i><span>' + lvl.t + '</span></div>' : '') +
    tile(room.pm, 'sparkle', 'PM2.5 ' + fmt.n(ha.num(room.pm))) + '</div>';
}

const kind = (g) => (g.main && g.main.startsWith('light.') ? 'light' : g.main && g.main.startsWith('switch.') ? 'plug' : 'other');
const SECTIONS = [['light', tr('Lights', 'Lumières'), 'bulb'], ['plug', tr('Plugs', 'Prises'), 'bolt'], ['other', tr('Other devices', 'Autres appareils'), 'home']];

function devicesHTML(groups) {
  if (!groups.length) return '<p class="empty">' + tr('No devices are linked to this room in Home Assistant.', 'Aucun appareil rattaché à cette pièce dans Home Assistant.') + '</p>';
  return SECTIONS.map(([k, title, ic]) => {
    const list = groups.filter((g) => kind(g) === k);
    if (!list.length) return '';
    const on = list.filter((g) => g.main && ha.val(g.main) === 'on').length;
    const warns = list.filter((g) => g.list.some((id) => ha.ok(id) && bad(id))).length;
    return '<div class="label rm-l">' + icon(ic, 16) + title + ' · ' + list.length +
      (k !== 'other' ? ' <span class="rm-count">' + many(on, 'on', 'on', 'allumée', 'allumées') + '</span>' : '') +
      (warns ? ' · <span class="rm-warn">' + warns + tr(' to watch', ' à surveiller') + '</span>' : '') + '</div>' +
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
  sheet('<div class="label">' + icon('home', 18) + tr('Room', 'Pièce') + '</div><div class="rm-head"><h2 class="sheet-h serif">' + esc(room.name) + '</h2>' +
    (room.light ? '<button class="chip" data-lights>' + icon('bulb', 18) + tr('Light settings', 'Réglages lumières') + '</button>' : '') + '</div>' +
    '<div class="rm-top">' + topHTML(room) + '</div><div class="rm-hist"><p class="empty">' + tr('Loading history…', 'Chargement de l’historique…') + '</p></div><div class="rm-body"><p class="empty">' + tr('Loading…', 'Chargement…') + '</p></div>', {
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
      }).catch((e) => { const b = $('.rm-body', el); if (b) b.innerHTML = '<p class="empty">' + tr('Devices unavailable: ', 'Appareils indisponibles : ') + esc(e.message) + '</p>'; });
    },
  });
}

export function placeOf(r, id) {
  const e = r.byId[id];
  if (!e) return null;
  const d = e.di ? r.dev[e.di] : null;
  return { area: r.area[e.ai || (d && d.area_id)] || null, device: d ? d.name_by_user || d.name : null, category: e.ec, group: !!ha.attr(id, 'entity_id') };
}
