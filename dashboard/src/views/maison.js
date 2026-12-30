import * as ha from '../ha.js';
import * as C from '../config.js';
import { $, $$, cap, esc, fmt, on, refresh, register, sheet, toast } from '../app.js';
import { icon } from '../icons.js';
import { LIGHT_ROOMS, openLights } from '../lights.js';
import { openRoom, placeOf, registries } from '../room.js';
import { euros, fmtEuro, monthKwh, price, todayKwh, unusual, weekKwh } from '../energy.js';
import { LOCALE, many, tr } from '../i18n.js';

export function airLevel(co2) {
  if (co2 < 800) return { k: 'ok', t: tr('Healthy air', 'Air sain') };
  if (co2 < 1200) return { k: 'mid', t: tr('Air out soon', 'À aérer bientôt') };
  return { k: 'bad', t: tr('Air out now', 'Aérer maintenant') };
}

const fail = (e) => toast(e.message, { error: true, icon: 'x' });

export function toggleLight(id) { ha.call('light', 'toggle', {}, { entity_id: id }).catch(fail); }
export function runScene(id, label) {
  ha.call('scene', 'turn_on', {}, { entity_id: id }).then(() => toast(tr('Scene ‘' + esc(label.trim()) + '’ started', 'Scène « ' + esc(label.trim()) + ' » lancée'), { icon: 'check' })).catch(fail);
}

function roomCard(r) {
  const t = r.temp ? ha.num(r.temp) : null;
  const co2 = r.co2 && ha.ok(r.co2) ? ha.num(r.co2) : null;
  const pm = r.pm && ha.ok(r.pm) ? ha.num(r.pm) : null;
  const lvl = co2 != null ? airLevel(co2) : null;
  const light = r.light && ha.ok(r.light) ? '<button class="m-light' + (ha.val(r.light) === 'on' ? ' is-on' : '') + '" data-light="' + r.light + '">' + icon('bulb', 22) + '</button>' : '';
  return '<div class="card m-room' + (lvl ? ' m-room--' + lvl.k : '') + '" data-room="' + C.ROOMS.indexOf(r) + '">' + light +
    '<div class="label">' + esc(r.short || r.name) + '</div>' +
    (r.temp ? '<div class="m-temp num">' + (t != null ? fmt.n(t, 1) + '°' : '–') + '</div>' : '') +
    (ha.ok(r.hum) ? '<div class="m-hum">' + icon('drop', 15) + fmt.n(ha.num(r.hum)) + tr('%', ' %') + '</div>' : '') +
    (lvl ? '<div class="m-air"><i class="co2p co2p--' + lvl.k + '">' + fmt.n(co2) + ' ppm</i><span>' + lvl.t + (pm != null ? ' · PM2.5 ' + fmt.n(pm) : '') + '</span></div>' : '') +
    '</div>';
}

const badge = (kind, ic) => '<i class="hs-ic hs-' + kind + '">' + icon(ic, 16) + '</i>';

// ------------------------------------------------------------ purifier control panel
let purifierBox = null;

function purifierPanelHTML() {
  const D = C.PURIFIER;
  const on = ha.val(D.fan) === 'on';
  const fan = ha.state(D.fan).attributes;
  const clim = ha.state(D.climate);
  const mode = clim ? clim.state : 'off';
  const target = clim ? clim.attributes.temperature : null;
  const auto = fan.preset_mode === 'Auto', hasAuto = !fan.preset_modes || fan.preset_modes.includes('Auto');
  const level = Math.round((fan.percentage || 0) / 10);
  const sw = (id) => ha.ok(id) && ha.val(id) === 'on';
  const lv = [];
  for (let i = 1; i <= 10; i++) lv.push('<button class="dy-lv dy-lv--' + i + (on && !auto && i <= level ? ' is-on' : '') + '" data-dy="level" data-v="' + i + '">' + i + '</button>');
  return '<div class="label">' + badge('fan', 'fan') + esc(D.name) + '</div>' +
    '<div class="dy-top"><h2 class="sheet-h">' + (on ? (mode === 'heat' ? tr('Heating', 'Chauffe') : tr('Fan on', 'Ventile')) : tr('Off', 'Arrêté')) + '</h2>' +
    '<button class="dy-power' + (on ? ' is-on' : '') + '" data-dy="power">' + icon('bolt', 26) + (on ? tr('Turn off', 'Éteindre') : tr('Turn on', 'Allumer')) + '</button></div>' +
    (D.climate ? '<div class="label dy-l">Mode</div><div class="dy-seg">' +
    '<button class="dy-cool' + (on && mode !== 'heat' ? ' is-on' : '') + '" data-dy="mode" data-v="cool">' + icon('fan', 22) + tr('Cool', 'Froid') + '</button>' +
    '<button class="dy-heat' + (on && mode === 'heat' ? ' is-on' : '') + '" data-dy="mode" data-v="heat">' + icon('sun', 22) + tr('Heat', 'Chaud') + '</button></div>' : '') +
    (mode === 'heat' && target != null ? '<div class="dy-temp"><button class="icon-btn" data-dy="temp" data-v="-1">' + icon('minus', 24) + '</button><b class="num">' + Math.round(target) + ' °C</b><button class="icon-btn" data-dy="temp" data-v="1">' + icon('plus', 24) + '</button></div>' : '') +
    '<div class="label dy-l">' + tr('Power', 'Puissance') + '</div><div class="dy-levels"' + (hasAuto ? '' : ' style="grid-template-columns:repeat(10,1fr)"') + '>' + lv.join('') +
    (hasAuto ? '<button class="dy-auto' + (on && auto ? ' is-on' : '') + '" data-dy="auto">Auto</button>' : '') + '</div>' +
    (D.osc || D.night || D.focus ? '<div class="label dy-l">Options</div><div class="chips">' : '<div>') +
    (ha.ok(D.osc) ? '<button class="chip dy-opt dy-opt--osc' + (sw(D.osc) ? ' is-on' : '') + '" data-dy="toggle" data-v="' + D.osc + '">' + icon('wind', 20) + 'Oscillation</button>' : '') +
    (ha.ok(D.night) ? '<button class="chip dy-opt dy-opt--night' + (sw(D.night) ? ' is-on' : '') + '" data-dy="toggle" data-v="' + D.night + '">' + icon('moon', 20) + tr('Night mode', 'Mode nuit') + '</button>' : '') +
    (ha.ok(D.focus) ? '<button class="chip dy-opt dy-opt--jet' + (sw(D.focus) ? ' is-on' : '') + '" data-dy="toggle" data-v="' + D.focus + '">' + icon('air', 20) + (sw(D.focus) ? tr('Focused jet', 'Jet concentré') : tr('Wide jet', 'Jet diffus')) + '</button>' : '') +
    '</div>';
}

function paintPurifier() {
  if (!purifierBox || !purifierBox.isConnected) { purifierBox = null; return; }
  $('.dy-body', purifierBox).innerHTML = purifierPanelHTML();
}

function purifierAction(b) {
  const D = C.PURIFIER;
  const on = ha.val(D.fan) === 'on';
  const act = b.dataset.dy, v = b.dataset.v;
  let p;
  if (act === 'power') p = ha.call('fan', on ? 'turn_off' : 'turn_on', {}, { entity_id: D.fan });
  else if (act === 'mode') p = ha.call('climate', 'set_hvac_mode', { hvac_mode: v }, { entity_id: D.climate });
  else if (act === 'temp') {
    const t = (ha.attr(D.climate, 'temperature') || 20) + parseInt(v, 10);
    p = ha.call('climate', 'set_temperature', { temperature: Math.max(1, Math.min(37, t)) }, { entity_id: D.climate });
  } else if (act === 'level') p = ha.call('fan', 'set_percentage', { percentage: parseInt(v, 10) * 10 }, { entity_id: D.fan });
  else if (act === 'auto') p = ha.call('fan', 'set_preset_mode', { preset_mode: 'Auto' }, { entity_id: D.fan });
  else if (act === 'toggle') p = ha.call('switch', 'toggle', {}, { entity_id: v });
  if (p) p.catch(fail);
}

function openPurifier() {
  sheet('<div class="dy-body"></div>', {
    cls: 'sheet--purifier',
    onMount: (box) => {
      purifierBox = box;
      paintPurifier();
      box.addEventListener('click', (e) => { const b = e.target.closest('[data-dy]'); if (b) purifierAction(b); });
    },
    onClose: () => { purifierBox = null; },
  });
}

ha.onChange((id) => { if (purifierBox && Object.values(C.PURIFIER).includes(id)) paintPurifier(); });

const VAC_STATES = { docked: tr('Docked', 'Sur sa base'), cleaning: tr('Cleaning', 'Ménage en cours'), returning: tr('Returning', 'Retour à la base'), idle: tr('Paused', 'En pause'), paused: tr('Paused', 'En pause'), error: tr('Error', 'En erreur') };

// Purifier and vacuum: one big toggle each, details stay with the HA app.
function devicesCard() {
  const btns = [];
  if (ha.ok(C.PURIFIER.fan)) {
    const on = ha.val(C.PURIFIER.fan) === 'on';
    const filter = ha.num(C.PURIFIER.filter);
    btns.push('<button class="m-tog m-tog--fan' + (on ? ' is-on' : '') + '" data-purifier>' + badge('fan', 'fan') +
      '<span><b>' + tr('Purifier', 'Purificateur') + '</b><i>' + (on ? (ha.val(C.PURIFIER.climate) === 'heat' ? tr('Heating', 'Chauffe') : tr('On', 'En marche')) : tr('Off', 'Arrêté')) + (filter != null ? tr(' · filter ', ' · filtre ') + fmt.n(filter) + tr('%', ' %') : '') + '</i></span>' + icon('right', 22) + '</button>');
  }
  if (ha.ok(C.VACUUM)) {
    const st = ha.val(C.VACUUM);
    const busy = st === 'cleaning' || st === 'returning';
    btns.push('<button class="m-tog m-tog--vac' + (busy ? ' is-on' : '') + '" data-vac="' + (busy ? 'return_to_base' : 'start') + '">' + badge('vac', 'vacuum') +
      '<span><b>' + tr('Vacuum', 'Aspirateur') + '</b><i>' + (VAC_STATES[st] || st) + ' · ' + (busy ? tr('tap to dock', 'toucher pour rentrer') : tr('tap to start', 'toucher pour lancer')) + '</i></span></button>');
  }
  const aer = aerationTile();
  if (aer) btns.push(aer);
  return btns.length ? '<div class="m-togs">' + btns.join('') + '</div>' : '';
}

function energyCard() {
  const kwh = todayKwh(), va = ha.num(C.POWER_VA), sub = ha.num(C.SUBSCRIPTION_A);
  if (kwh == null && va == null) return '';
  const pct = va != null && sub ? Math.min(100, Math.round(va / (sub * 230) * 100)) : null;
  const odd = unusual();
  const row = (label, k) => '<li><span>' + label + '</span><b>' + fmtEuro(euros(k)) + '</b><em>' + (k == null ? '' : fmt.n(k, 0) + ' kWh') + '</em></li>';
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return '<div class="card m-dev m-energy"><div class="label">' + badge('power', 'bolt') + tr('Electricity', 'Électricité') +
    (odd ? '<span class="m-odd">' + tr('Unusual', 'Inhabituel') + '</span>' : '') + '</div>' +
    '<div class="m-e-top"><div><div class="m-dev-state num">' + (price() == null && kwh != null ? fmt.n(kwh, 1) + ' kWh' : fmtEuro(euros(kwh))) + '</div>' + (kwh != null ? '<div class="m-sub">' + (price() == null ? '' : fmt.n(kwh, 1) + ' kWh ') + tr('today', 'aujourd’hui') + '</div>' : '') +
    (va != null ? '<div class="m-sub">' + fmt.n(va) + ' VA' + (pct != null ? ' · ' + pct + tr('%', ' %') : '') + '</div>' : '') + '</div>' +
    (C.ENERGY_INDEX ? '<ul class="m-e-list">' + row(tr('7 days', '7 jours'), weekKwh()) + row(cap(fmt.month(now)), monthKwh(0)) + row(cap(fmt.month(last)), monthKwh(-1)) + '</ul>' : '') + '</div>' +
    energyBars() + (price() != null ? '<div class="m-sub m-e-price">' + tr('Base rate €' + price().toLocaleString(LOCALE) + '/kWh, excl. standing charge', 'Tarif Base ' + price().toLocaleString(LOCALE) + ' €/kWh, hors abonnement') + '</div>' : '') + '</div>';
}


// ------------------------------------------------------------ registry-backed cards
let reg = null;
ha.onConnect(() => { registries().then((r) => { reg = r; refresh('maison'); }).catch((e) => console.warn('registries', e)); });
// The light group of an area: the one of the room that holds it, else the one of the same name.
function groupOf(area) {
  const room = C.ROOMS.find((r) => r.light && r.areas.some((a) => reg && reg.area[a] === area));
  return room ? room.light : Object.keys(LIGHT_ROOMS).find((id) => LIGHT_ROOMS[id].name === area);
}
const place = (id) => (reg ? placeOf(reg, id) : null);
const strip = (name, words) => String(name || '').replace(new RegExp('\\s*(' + words + ')\\s*$', 'i'), '').trim();

function aerationTile() {
  if (!ha.ok(C.AERATION)) return '';
  const advice = ha.val(C.AERATION);
  const go = /a[ée]rez/i.test(advice) && !/pas|n.a[ée]rez/i.test(advice);
  const out = ha.attr(C.WEATHER, 'temperature');
  const stuffy = C.ROOMS.filter((r) => r.co2 && ha.ok(r.co2) && ha.num(r.co2) >= 800).sort((a, b) => ha.num(b.co2) - ha.num(a.co2));
  const why = stuffy.length ? stuffy.map((r) => esc(r.short || r.name) + ' ' + fmt.n(ha.num(r.co2)) + ' ppm').join(', ') : tr('CO₂ fine everywhere', 'CO₂ correct partout');
  return '<div class="m-tog m-tog--air' + (go || stuffy.length ? ' is-on' : '') + '">' + badge('air', 'wind') +
    '<span><b>' + (stuffy.length && !go ? tr('Air out ', 'Aérer ') + esc(stuffy[0].short || stuffy[0].name) : esc(advice)) + '</b><i>' + (out != null ? fmt.n(out) + tr('° outside · ', '° dehors · ') : '') + why + '</i></span></div>';
}

const ACTIVE_MEDIA = { playing: 1, on: 1, paused: 1 };
// Speakers have their own tab, and a HomePod exists twice: once per integration.
const isSpeaker = (id) => /homepod/.test(id) || C.PLAYERS.some((p) => p.id === id && !p.native);
function onNow() {
  const lights = {}, others = [];
  Object.keys(ha.allStates()).forEach((id) => {
    const d = id.split('.')[0], s = ha.state(id), p = place(id);
    if (!p || p.category != null || C.IGNORE_HEALTH.test(id) && d !== 'media_player') return;
    if (d === 'light' && s.state === 'on' && !p.group && !/_dnd/.test(id)) (lights[p.area || tr('Other', 'Autre')] = lights[p.area || tr('Other', 'Autre')] || []).push(id);
    else if ((d === 'fan' && s.state === 'on') || (d === 'media_player' && ACTIVE_MEDIA[s.state] && !isSpeaker(id)) || (d === 'climate' && s.state !== 'off' && ha.ok(id))) others.push(id);
  });
  return { lights, others };
}

const powerSensors = () => Object.keys(ha.allStates()).filter((id) => id.startsWith('sensor.') && ha.attr(id, 'device_class') === 'power' && ha.attr(id, 'unit_of_measurement') === 'W');
function consumers(ids) {
  return ids.filter((id) => ha.num(id) > 0.5)
    .map((id) => {
      const p = place(id) || {}, name = strip(p.device || ha.attr(id, 'friendly_name'), 'power|puissance');
      return { id, w: ha.num(id), name: p.area && name.indexOf(p.area) < 0 ? name + ' · ' + p.area : name };
    }).sort((a, b) => b.w - a.w);
}

function nowCard() {
  const { lights, others } = onNow();
  const rooms = Object.keys(lights).sort();
  const count = rooms.reduce((n, r) => n + lights[r].length, 0);
  const lightRows = rooms.map((r) => {
    const g = groupOf(r);
    return '<li><button class="m-now-room" ' + (g ? 'data-group="' + g + '"' : '') + '>' + icon('bulb', 18) + '<span>' + esc(r) + '</span><b>' + lights[r].length + '</b></button></li>';
  }).join('');
  const otherRows = others.map((id) => {
    const p = place(id) || {};
    return '<li><button class="m-now-dev" data-tg="' + (id.startsWith('fan.') ? id : '') + '"' + (id.startsWith('fan.') ? '' : ' disabled') + '>' +
      icon(id.startsWith('fan.') ? 'fan' : id.startsWith('media_player.') ? 'film' : 'thermo', 18) + '<span>' + esc(strip(p.device || ha.attr(id, 'friendly_name'), '')) + '</span><em>' + esc(p.area || '') + '</em></button></li>';
  }).join('');
  const measured = powerSensors(), list = consumers(measured), top = list.slice(0, 5), max = top.length ? top[0].w : 1;
  const total = list.reduce((n, c) => n + c.w, 0), va = ha.num(C.POWER_VA);
  return '<div class="card m-now"><div class="label">' + badge('power', 'bulb') + tr('On now', 'Allumé maintenant') +
    (count ? '<button class="m-alloff" data-alloff>' + tr('All off', 'Tout éteindre') + '</button>' : '') + '</div>' +
    (count || others.length ? '<ul class="m-now-list">' + lightRows + otherRows + '</ul>' : '<p class="m-sub m-now-empty">' + tr('Everything is off.', 'Tout est éteint.') + '</p>') +
    (!measured.length && va == null ? '' : '<div class="label m-now-l">' + badge('power', 'bolt') + tr('Using power', 'Ce qui consomme') + (va != null ? '<span class="m-now-va">' + fmt.n(va) + tr(' VA at the meter', ' VA au compteur') + '</span>' : '') + '</div>' +
    (top.length ? '<ul class="m-cons">' + top.map((c) => '<li><span>' + esc(c.name) + '</span><i><s style="width:' + Math.max(4, Math.round(c.w / max * 100)) + '%"></s></i><b class="num">' + fmt.n(c.w) + ' W</b></li>').join('') + '</ul>' +
      '<p class="m-sub">' + fmt.n(total) + tr(' W on metered plugs', ' W sur les prises mesurées') + (va ? ' · ' + Math.min(100, Math.round(total / va * 100)) + tr('% of total', ' % du total') : '') + '</p>' : '<p class="m-sub">' + tr('No plug is drawing power.', 'Aucune prise ne consomme.') + '</p>')) +
    '</div>';
}

function toCheck() {
  if (!reg) return [];
  const out = [], seen = {};
  Object.keys(ha.allStates()).forEach((id) => {
    const s = ha.state(id), p = place(id);
    if (!p || p.category === 0 || C.IGNORE_HEALTH.test(id) || C.MUTED_HEALTH.test(id)) return;
    const key = p.device || id;
    if (s.state === 'unavailable' && p.device && /^(light|fan|binary_sensor|sensor)\./.test(id) && !seen[key]) {
      if (id.startsWith('sensor.') && !/temperature|humid/.test(ha.attr(id, 'device_class') || '')) return;
      seen[key] = 1;
      const since = new Date(s.last_changed);
      out.push({ bad: true, ic: 'x', name: p.device || ha.attr(id, 'friendly_name'), text: tr('offline · ', 'hors ligne · ') + since.getDate() + '/' + (since.getMonth() + 1), order: 0 });
    } else if (ha.attr(id, 'device_class') === 'battery' && ha.num(id) != null && ha.num(id) <= C.LOW_BATTERY_PCT && !seen[key + 'b']) {
      seen[key + 'b'] = 1;
      out.push({ bad: ha.num(id) <= 20, ic: 'bolt', name: (p.device || strip(ha.attr(id, 'friendly_name'), 'batterie|battery')) + (p.area ? ' · ' + p.area : ''), text: tr('battery ', 'pile ') + Math.round(ha.num(id)) + tr('%', ' %'), order: 1 });
    }
  });
  return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

const checkRow = (c) => '<li class="' + (c.bad ? 'is-bad' : '') + '"><span>' + esc(c.name) + '</span><b>' + c.text + '</b></li>';
function openToCheck() {
  sheet('<div class="label">' + icon('bell', 18) + tr('Home', 'Maison') + '</div><h2 class="sheet-h serif">' + tr('To check', 'À vérifier') + '</h2><ul class="sd-list m-check-all">' + toCheck().map(checkRow).join('') + '</ul>');
}

function safetyCard() {
  const rows = [];
  C.LEAKS.forEach((l) => { if (ha.ok(l.id)) rows.push([ha.val(l.id) === 'on', 'drop', l.name, ha.val(l.id) === 'on' ? tr('leak', 'fuite') : tr('dry', 'sec')]); });
  C.SMOKE.forEach((s) => { if (ha.ok(s.id)) rows.push([ha.val(s.id) === 'on', 'smoke', C.SMOKE.length > 1 ? tr('Smoke · ', 'Fumée · ') + s.name : tr('Smoke', 'Fumée'), ha.val(s.id) === 'on' ? tr('SMOKE', 'FUMÉE') : tr('clear', 'rien')]); });
  C.DOORS.forEach((d) => { if (ha.ok(d.id)) rows.push([ha.val(d.id) === 'on', 'door', d.short || d.name, ha.val(d.id) === 'on' ? tr('open', 'ouverte') : tr('closed', 'fermée')]); });
  const alerts = rows.filter((r) => r[0]);
  const check = toCheck(), more = check.length > 5 ? check.length - 4 : 0;
  const modes = C.MODES.filter((m) => ha.ok(m.id)).map((m) =>
    '<button class="chip' + (ha.val(m.id) === 'on' ? ' is-on' : '') + '" data-mode-toggle="' + m.id + '">' + esc(m.name) + '</button>').join('');
  const sensors = C.LEAKS.length + C.SMOKE.length + C.DOORS.length;
  if (!sensors && !check.length && !modes) return '';
  const kinds = [[C.LEAKS, tr('leaks', 'fuites')], [C.SMOKE, tr('smoke', 'fumée')], [C.DOORS, tr('doors', 'portes')]].filter((k) => k[0].length).map((k) => k[1]).join(', ');
  return '<div class="card m-safety"><div class="m-saf-cols"' + (!sensors ? ' style="grid-template-columns:1fr"' : '') + '>' + (sensors ? '<div class="m-saf-col"><div class="label">' + badge('lock', 'lock') + tr('Safety', 'Sécurité') + '</div><ul class="m-saf-list">' +
    (alerts.length ? alerts.map((r) => '<li>' + icon(r[1], 18) + '<span>' + esc(r[2]) + '</span><b class="hs-v hs-v--bad">' + r[3] + '</b></li>').join('')
      : '<li class="m-saf-ok">' + icon('check', 18) + '<span>' + tr('All normal', 'Tout est normal') + '<small>' + many(rows.length, 'sensor', 'sensors', 'capteur', 'capteurs') + tr(': ', ' : ') + kinds + '</small></span></li>') + '</ul></div>' : '') +
    (check.length ? '<button class="m-saf-col m-tocheck-col" data-check><div class="label m-tocheck-l">' + badge('alert', 'bell') + tr('To check · ', 'À vérifier · ') + check.length + '</div><ul class="m-tocheck">' +
      check.slice(0, more ? 4 : 5).map(checkRow).join('') +
      (more ? '<li class="m-tocheck-more"><span>+ ' + more + tr(' more', ' autres') + '</span><b>' + tr('see all', 'tout voir') + '</b></li>' : '') + '</ul></button>' : '') + '</div>' +
    (modes ? '<div class="chips m-modes">' + modes + '</div>' : '') + '</div>';
}

// ------------------------------------------------------------ history (recorder long-term statistics)
let history = null;
let historyAt = 0;
const historyDays = 7;

async function loadHistory() {
  if (!C.ENERGY_INDEX) return;
  if (history && Date.now() - historyAt < 30 * 60000 && history.days === historyDays) return;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (historyDays - 1));
  try {
    const r = await ha.rpc({
      type: 'recorder/statistics_during_period', start_time: start.toISOString(), period: 'day',
      statistic_ids: [C.ENERGY_INDEX], types: ['change'],
    });
    history = { days: historyDays, data: r };
    historyAt = Date.now();
    refresh('maison');
  } catch (e) { console.warn('history', e); }
}
ha.onConnect(() => { loadHistory(); });

const dayLabel = (ms) => {
  const d = new Date(ms);
  if (historyDays > 7) return d.getDate() + '/' + (d.getMonth() + 1);
  return new Date().toDateString() === d.toDateString() ? tr('today', 'auj.') : tr(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'])[d.getDay()];
};

function energyBars() {
  const pts = history && history.data[C.ENERGY_INDEX] ? history.data[C.ENERGY_INDEX].filter((p) => p.change != null && p.change > 0).slice(-7) : [];
  if (pts.length < 2) return '';
  const max = Math.max.apply(null, pts.map((p) => p.change));
  return '<div class="m-ebars">' + pts.map((p) => '<span><i style="height:' + Math.max(6, Math.round(p.change / max * 100)) + '%"></i><b>' + (euros(p.change) != null ? tr('€' + fmt.n(euros(p.change), 2), fmt.n(euros(p.change), 2) + ' €') : fmt.n(p.change, 1)) + '</b><em>' + dayLabel(p.start) + '</em></span>').join('') + '</div>';
}

// The stylesheet places six rooms side by side; beyond that the row scrolls.
const roomColumns = (n) => (n === 6 ? '' : n > 6 ? 'grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:calc((100% - 60px) / 6);overflow-x:auto' : 'grid-template-columns:repeat(' + n + ',minmax(0,1fr))');

// « Allumé maintenant » keeps the right column; the cards on the left take the place of the missing ones.
function gridHTML() {
  const top = [devicesCard(), energyCard()].filter(Boolean), safety = safetyCard();
  const cls = (top.length === 1 ? ' m-grid--wide' : '') + (top.length && safety ? '' : ' m-grid--row') + (top.length || safety ? '' : ' m-grid--now');
  return '<div class="m-grid' + cls + '">' + top.join('') + nowCard() + safety + '</div>';
}

function render(el) {
  const rooms = C.ROOMS.filter((r) => (r.temp ? ha.ok(r.temp) : r.areas.length));
  el.innerHTML = '<div class="maison">' + (rooms.length ? '<div class="m-rooms" style="' + roomColumns(rooms.length) + '">' + rooms.map(roomCard).join('') + '</div>' : '') + gridHTML() + '</div>';
  $$('[data-light]', el).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openLights(b.dataset.light); }));
  $$('[data-room]', el).forEach((c) => c.addEventListener('click', () => openRoom(C.ROOMS[+c.dataset.room])));
  const d = $('[data-purifier]', el);
  if (d) d.addEventListener('click', openPurifier);
  $$('[data-mode-toggle]', el).forEach((b) => b.addEventListener('click', () => ha.call(b.dataset.modeToggle.split('.')[0], 'toggle', {}, { entity_id: b.dataset.modeToggle }).catch(fail)));
  $$('[data-vac]', el).forEach((b) => b.addEventListener('click', () => ha.call('vacuum', b.dataset.vac, {}, { entity_id: C.VACUUM }).catch(fail)));
  $$('[data-tg]', el).forEach((b) => b.addEventListener('click', () => ha.call(b.dataset.tg.split('.')[0], 'toggle', {}, { entity_id: b.dataset.tg }).catch(fail)));
  $$('[data-group]', el).forEach((b) => b.addEventListener('click', () => openLights(b.dataset.group)));
  const chk = $('[data-check]', el);
  if (chk) chk.addEventListener('click', openToCheck);
  const off = $('[data-alloff]', el);
  if (off) off.addEventListener('click', () => ha.call('light', 'turn_off', {}, { entity_id: C.ALL_LIGHTS || Object.values(onNow().lights).flat() }).then(() => toast(tr('Lights off', 'Lumières éteintes'), { icon: 'check' })).catch(fail));
}

let pending = false, slowAt = 0;
// Plug power sensors report every few seconds: those only repaint every 10 s on the A33.
ha.onChange((id) => {
  if (pending) return;
  const fast = id.charAt(0) === '_' || C.WATCHED.has(id) || /^(light|fan|media_player|binary_sensor)\./.test(id);
  const slow = !fast && id.startsWith('sensor.') && (ha.attr(id, 'device_class') === 'power' || ha.attr(id, 'device_class') === 'battery');
  if (!fast && !(slow && Date.now() - slowAt > 10000)) return;
  if (slow) slowAt = Date.now();
  pending = true;
  setTimeout(() => { pending = false; refresh('maison'); }, 300);
});

on('energy', () => refresh('maison'));

register('maison', { show: render, update: render });
