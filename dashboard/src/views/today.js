import * as ha from '../ha.js';
import * as C from '../config.js';
import { $, $$, addDays, dayStart, esc, every, fmt, cap, go, on, refresh, register, sameDay, toast } from '../app.js';
import { icon, weatherIcon } from '../icons.js';
import { cond, eventsOn, forecast, upcoming, calendarsLoaded } from '../data.js';
import { airLevel, toggleLight, runScene } from './maison.js';
import { openLights } from '../lights.js';
import { openWeather } from '../weather-sheet.js';
import { completeItem, dueOn, dueToday } from '../lists.js';
import { hub } from '../hub.js';
import { scenesFor } from '../scenes.js';
import { moment } from '../settings.js';
import { todayGrid } from '../today-grid.js';
import { matchPlace } from '../labels.js';
import { vigilance, vigilanceLabel } from '../vigilance.js';
import { euros, fmtEuro, todayKwh, unusual } from '../energy.js';
import { miniPlayer, bindPlayer } from './music.js';
import { many, tr } from '../i18n.js';

function clockHTML() {
  const n = new Date();
  return '<div class="t-clock"><div class="t-time num">' + fmt.time(n) + '</div>' +
    '<div class="t-date"><b>' + cap(fmt.day(n)) + '</b> <span class="serif">' + fmt.date(n) + ' ' + fmt.month(n) + '</span></div></div>';
}

// Day the evening/late layout looks ahead to: tomorrow before midnight, today after it.
function focusDay(m) {
  const now = new Date();
  return m === 'tomorrow' && now.getHours() >= 12 ? addDays(dayStart(now), 1) : dayStart(now);
}
function dailyFor(day) {
  return forecast.daily.filter((d) => sameDay(new Date(d.datetime), day))[0] || null;
}
function advice(d) {
  if (!d) return '';
  if (d.precipitation >= 1) return tr('Take an umbrella', 'Prends un parapluie');
  if (d.temperature <= 8) return tr('Wrap up warm', 'Couvre-toi bien');
  if (d.temperature >= 28) return tr('It will be hot', 'Il va faire chaud');
  if (d.templow != null && d.templow <= 3) return tr('Frost possible early', 'Gel possible le matin');
  return '';
}
function hoursHTML(list, cls) {
  return '<ul class="t-hours' + (cls ? ' ' + cls : '') + '">' + list.map((h) => {
    const d = new Date(h.datetime);
    return '<li><span>' + tr(String(d.getHours()).padStart(2, '0') + ':00', d.getHours() + ' h') + '</span>' + weatherIcon(cond(h.condition)[1], 26) + '<b class="num">' + Math.round(h.temperature) + '°</b>' +
      '<i>' + (h.precipitation ? fmt.n(h.precipitation, 1) + ' mm' : '') + '</i></li>';
  }).join('') + '</ul>';
}

function weatherHTML(m) {
  if (!ha.ok(C.WEATHER)) return '<div class="card t-weather"><div class="label">' + tr('Weather', 'Météo') + '</div><p class="empty">' + tr('Weather unavailable', 'Météo indisponible') + '</p></div>';
  const w = ha.state(C.WEATHER);
  const extras = [];
  const vig = vigilance(ha.val(C.VIGILANCE));
  if (vig && vig !== 'vert') extras.push('<span class="chip wx-vig--' + vig + '">' + vigilanceLabel(vig) + '</span>');
  const uv = ha.num(C.UV);
  if (uv != null && uv >= 6 && m !== 'tomorrow') extras.push('<span class="chip is-warn">UV ' + uv + '</span>');
  C.WEATHER_CHIPS.forEach((c) => {
    if (ha.ok(c.id) && (!c.when || ha.val(c.when) === 'on')) extras.push('<span class="chip">' + esc((c.label + ' ' + ha.val(c.id)).trim()) + '</span>');
  });
  const lineHTML = (text, aside) => '<div class="t-w-line"><p class="t-w-rain serif">' + text + '</p>' + (extras.join('') || aside || '') + '</div>';

  if (m === 'tomorrow') {
    const day = focusDay(m), f = dailyFor(day);
    const [label, ic] = f ? cond(f.condition) : cond(w.state);
    const morning = forecast.hourly.filter((h) => { const d = new Date(h.datetime); return sameDay(d, day) && d.getHours() >= 7 && d.getHours() <= 22 && d.getHours() % 3 === 1; }).slice(0, 6);
    return '<div class="card t-weather t-weather--tmw" data-weather>' +
      '<div class="t-w-now">' + weatherIcon(ic, 64) + '<div class="t-w-temp num">' + (f ? Math.round(f.temperature) + '°' : '–') + '</div>' +
      '<div class="t-w-txt"><b>' + (sameDay(day, new Date()) ? tr('Today', 'Aujourd’hui') : tr('Tomorrow', 'Demain')) + '</b><span>' + label + (f && f.templow != null ? ' · min ' + Math.round(f.templow) + '°' : '') + '</span></div></div>' +
      lineHTML(advice(f) || (f && f.precipitation ? fmt.n(f.precipitation, 1) + tr(' mm of rain expected', ' mm de pluie prévus') : tr('No rain expected', 'Pas de pluie prévue')), '<span class="t-w-at">' + tr('now ', 'maintenant ') + Math.round(w.attributes.temperature) + '°</span>') +
      (morning.length ? hoursHTML(morning) : '') + '</div>';
  }

  const [label, ic] = cond(w.state);
  const today = forecast.daily[0];
  const hi = today ? Math.round(today.temperature) : null;
  const lo = today && today.templow != null ? Math.round(today.templow) : null;
  let line;
  const nr = ha.val(C.NEXT_RAIN);
  // Without a rain sensor only the forecast of the day can be told.
  const dry = C.NEXT_RAIN ? tr('No rain this hour', 'Pas de pluie dans l’heure') : !today ? '' : today.precipitation ? fmt.n(today.precipitation, 1) + tr(' mm of rain expected', ' mm de pluie prévus') : tr('No rain expected', 'Pas de pluie prévue');
  if (nr && nr !== 'unknown' && nr !== 'unavailable') line = tr('Rain around ', 'Pluie vers ') + fmt.time(new Date(nr));
  else if (m === 'morning') line = advice(today) || dry;
  // Two chips leave no room for a line that says nothing special.
  else line = extras.length > 1 ? '' : dry;
  let bottom;
  if (m === 'evening') {
    const t = dailyFor(addDays(dayStart(new Date()), 1));
    bottom = hoursHTML(forecast.hourly.slice(1, 4), 't-hours--row') +
      (t ? '<p class="t-w-tmw">' + weatherIcon(cond(t.condition)[1], 22) + '<b>' + tr('Tomorrow', 'Demain') + '</b> ' + cond(t.condition)[0].toLowerCase() + ' · ' + Math.round(t.temperature) + '°' + (t.templow != null ? ' / ' + Math.round(t.templow) + '°' : '') +
        (advice(t) ? ' · ' + advice(t).toLowerCase() : '') + '</p>' : '');
  } else bottom = hoursHTML(forecast.hourly.slice(1, 7));
  return '<div class="card t-weather" data-weather>' +
    '<div class="t-w-now">' + weatherIcon(ic, 64) + '<div class="t-w-temp num">' + Math.round(w.attributes.temperature) + '°</div>' +
    '<div class="t-w-txt"><b>' + label + '</b><span>' + (hi != null ? 'max ' + hi + '°' + (lo != null ? ' · min ' + lo + '°' : '') : '') + '</span></div></div>' +
    lineHTML(line) + bottom + '</div>';
}

// Homelab health from the hub; only problems are ever shown.
let homelab = [];
function poll(feature, ms, load, done) {
  if (!C.FEATURES[feature]) return;
  const run = async () => { done(await load().catch(() => null)); schedule(); };
  run();
  every(ms, run);
}
poll('homelab', 60000, () => hub('/homelab'), (d) => { homelab = (d && d.problems) || []; });

function backupProblem() {
  if (!ha.ok(C.BACKUP)) return null;
  const hours = (Date.now() - new Date(ha.val(C.BACKUP))) / 3600000;
  const days = Math.round(hours / 24);
  return hours > 30 ? tr('last one ' + days + ' d ago', 'dernière il y a ' + days + ' j') : null;
}

function downFor(d) {
  const mins = (Date.now() - d) / 60000;
  if (mins < 60) return fmt.mins(mins);
  if (mins < 48 * 60) return Math.floor(mins / 60) + ' h';
  return Math.floor(mins / 1440) + tr(' d', ' j');
}

function downSince(d) {
  const now = new Date(), yesterday = sameDay(d, addDays(now, -1));
  if (yesterday || sameDay(d, now)) return tr('offline since ' + (yesterday ? 'yesterday ' : ''), 'hors ligne depuis ' + (yesterday ? 'hier ' : '')) + fmt.time(d);
  const m = fmt.month(d);
  return tr('offline since ' + fmt.date(d) + ' ' + m.slice(0, 3), 'hors ligne depuis le ' + fmt.date(d) + ' ' + (m.length > 5 ? m.slice(0, m === 'juillet' ? 4 : 3) + '.' : m));
}

function homelabIssue(c) {
  if (!c.since) return ['lab', 'bolt', c.label, tr('offline', 'hors ligne'), 'warn'];
  const d = new Date(c.since);
  return ['lab', 'bolt', c.label, downFor(d), 'warn', downSince(d)];
}

function homeStatusHTML() {
  // Without Home Assistant nothing can be said about doors, leaks or smoke.
  if (!ha.isConnected()) {
    return '<div class="card t-status t-status--ok t-status--unknown"><div class="label">' + icon('home', 18) + tr('Home', 'Maison') + '</div>' +
      '<div class="t-ok"><span>' + icon('clock', 30) + '</span><b>' + tr('Status unknown', 'État inconnu') + '</b><em>' + tr('Connecting to Home Assistant…', 'Connexion à Home Assistant…') + '</em></div></div>';
  }
  const issues = [];
  C.DOORS.forEach((d) => { if (ha.val(d.id) === 'on') issues.push(['door', 'door', d.name, tr('open', 'ouverte'), 'bad']); });
  C.LEAKS.forEach((l) => { if (ha.val(l.id) === 'on') issues.push(['water', 'drop', tr('Leak · ', 'Fuite · ') + l.name, tr('water detected', 'eau détectée'), 'bad']); });
  C.SMOKE.forEach((s) => { if (ha.val(s.id) === 'on') issues.push(['smoke', 'smoke', C.SMOKE.length > 1 ? tr('Smoke · ', 'Fumée · ') + s.name : tr('Smoke', 'Fumée'), tr('detected', 'détectée'), 'bad']); });
  homelab.forEach((c) => issues.push(homelabIssue(c)));
  const bk = backupProblem();
  if (bk) issues.push(['lab', 'undo', tr('Home Assistant backup', 'Sauvegarde Home Assistant'), tr('overdue', 'en retard'), 'warn', bk]);
  const odd = unusual();
  if (odd) issues.push(['power', 'bolt', tr('Electricity', 'Électricité'), '~' + fmt.n(odd.projected, 0) + ' kWh', 'warn', tr('unusual, usually ~', 'inhabituel, plutôt ~') + fmt.n(odd.usual, 0) + tr(' kWh a day', ' kWh par jour')]);

  const kwh = todayKwh(), cost = euros(kwh);
  const power = kwh != null ? '<p class="t-ok-power">' + icon('bolt', 18) + fmt.n(kwh, 1) + ' kWh' + (cost != null ? ' · <b>' + fmtEuro(cost) + '</b>' : '') + tr(' today', ' aujourd’hui') + '</p>' : '';
  if (!issues.length) {
    // One line only: the last mode of the list wins.
    const active = C.MODES.filter((x) => ha.val(x.id) === 'on').pop();
    return '<div class="card t-status t-status--ok"><div class="label">' + icon('home', 18) + tr('Home', 'Maison') + '</div>' +
      '<div class="t-ok"><span>' + icon('check', 34) + '</span><b>' + tr('All is well', 'Tout va bien') + '</b><em>' + (C.FEATURES.homelab ? tr('Home and servers all fine', 'Maison et serveurs au vert') : tr('No alerts at home', 'Aucune alerte à la maison')) + '</em></div>' +
      (active ? '<p class="t-ok-mode">' + esc(tr(/^mode | mode$/i.test(active.name) ? active.name : active.name + ' mode', /^mode /i.test(active.name) ? active.name : 'Mode ' + active.name.toLowerCase())) + tr(' on', ' actif') + '</p>' : '') + power + '</div>';
  }
  const severe = issues.some((r) => r[4] === 'bad');
  const shown = issues.length > 3 ? 2 : 3, more = issues.length - shown;
  return '<div class="card t-status ' + (severe ? 't-status--alert' : 't-status--warn') + '"><div class="label">' + icon('home', 18) + tr('Home', 'Maison') + '</div><ul class="t-rows' + (issues.length <= 2 ? ' t-rows--roomy' : '') + '">' +
    issues.slice(0, shown).map((r) => '<li><i class="hs-ic hs-' + r[0] + '">' + icon(r[1], 18) + '</i><span>' + esc(r[2]) +
      (r[5] ? '<small>' + esc(r[5]) + '</small>' : '') + '</span><b class="hs-v hs-v--' + r[4] + '">' + esc(r[3]) + '</b></li>').join('') +
    (more > 0 ? '<li class="mute">+ ' + many(more, 'more', 'more', 'autre', 'autres') + '</li>' : '') + '</ul>' + power + '</div>';
}

function modesHTML() {
  const modes = C.MODES.filter((m) => ha.ok(m.id)).map((m) =>
    '<button class="chip' + (ha.val(m.id) === 'on' ? ' is-on' : '') + '" data-mode-toggle="' + m.id + '">' + icon(m.icon, 22) + esc(m.name) + '</button>').join('');
  return '<div class="card t-modes"><div class="label">' + icon('person', 18) + 'Modes</div>' + (modes ? '<div class="chips">' + modes + '</div>' : '<p class="empty">' + tr('Modes unavailable', 'Modes indisponibles') + '</p>') + '</div>';
}

function todoHTML(list, max) {
  return '<ul class="t-todo">' + list.slice(0, max).map((i) =>
    '<li><button class="m-check" data-todo="' + esc(i.uid) + '" aria-label="' + tr('Done', 'Fait') + '"></button><span>' + esc(i.summary) + '</span></li>').join('') +
    (list.length > max ? '<li class="mute">+ ' + many(list.length - max, 'more', 'more', 'autre', 'autres') + '</li>' : '') + '</ul>';
}

function agendaHTML(m) {
  const now = new Date();
  if (!C.CALENDARS.length) return sideHTML();
  if (!calendarsLoaded()) return '<div class="card t-agenda"><div class="label">' + icon('calendar', 18) + tr('Calendar', 'Agenda') + '</div><p class="empty">' + (ha.isConnected() ? tr('Loading calendars…', 'Chargement des agendas…') : tr('Calendar unavailable', 'Agenda indisponible')) + '</p></div>';
  const todays = eventsOn(now).filter((e) => e.allDay || e.end > now);
  let title = tr('Calendar', 'Agenda'), body = '';

  if (m === 'tomorrow') {
    const day = focusDay(m), isToday = sameDay(day, now);
    const evs = eventsOn(day).filter((e) => e.allDay || e.end > now);
    const todos = isToday ? dueToday() : dueOn(day, false);
    title = (isToday ? tr('Today', 'Aujourd’hui') : tr('Tomorrow', 'Demain')) + ' · ' + fmt.long(day);
    body += evs.length ? '<ul class="t-evs">' + evs.map((e) => evRow(e, true)).join('') + '</ul>' : '<p class="t-free serif">' + tr('Nothing planned ', 'Rien de prévu ') + (isToday ? tr('today', 'aujourd’hui') : tr('tomorrow', 'demain')) + '.</p>';
    if (todos.length) body += '<div class="label t-next-l">' + icon('bell', 16) + tr('To do', 'À faire') + '</div>' + todoHTML(todos, 3);
    const tonight = isToday ? [] : todays.filter((e) => !e.allDay);
    if (tonight.length) body += '<div class="label t-next-l">' + tr('Tonight', 'Ce soir') + '</div><ul class="t-evs t-evs--next">' + tonight.map((e) => evRow(e, true)).join('') + '</ul>';
  } else {
    if (todays.length) body += '<ul class="t-evs">' + todays.map((e) => evRow(e, true)).join('') + '</ul>';
    else body += '<p class="t-free serif">' + (m === 'evening' ? tr('Nothing else tonight.', 'Plus rien ce soir.') : tr('Nothing planned today.', 'Rien de prévu aujourd’hui.')) + '</p>';
    const todo = dueToday();
    if (todo.length) body += '<div class="label t-next-l">' + icon('bell', 16) + tr('To do', 'À faire') + '</div>' + todoHTML(todo, 3);
    if (m === 'evening') {
      const tmw = addDays(dayStart(now), 1), evs = eventsOn(tmw), todos = dueOn(tmw, false);
      body += '<div class="label t-next-l">' + tr('Tomorrow · ', 'Demain · ') + fmt.long(tmw) + '</div>' +
        (evs.length || todos.length ? '<ul class="t-evs t-evs--next">' + evs.slice(0, 3).map((e) => evRow(e, true)).join('') + '</ul>' + (todos.length ? todoHTML(todos, 2) : '') : '<p class="mute">' + tr('Nothing planned.', 'Rien de prévu.') + '</p>');
    } else {
      const next = upcoming(40).filter((e) => !sameDay(e.start, now) && e.start > now);
      if (next.length) body += '<div class="label t-next-l">' + tr('Coming up', 'Ensuite') + '</div><ul class="t-evs t-evs--next">' + next.slice(0, parcels.length ? 2 : todays.length ? 3 : 4).map((e) => evRow(e, false)).join('') + '</ul>';
    }
  }
  return '<div class="card t-agenda" data-go-view="agenda"><div class="label">' + icon('calendar', 18) + cap(title) + '</div>' + body + parcelsHTML() + footballHTML() + '</div>';
}
// The same card in a home without calendars: reminders, parcels and football.
function sideHTML() {
  const todo = dueToday(), news = parcelsHTML() + footballHTML();
  const head = C.REMINDERS ? '<div class="label">' + icon('bell', 18) + tr('To do', 'À faire') + '</div>' + (todo.length ? todoHTML(todo, 6) : '<p class="t-free serif">' + tr('Nothing to do today.', 'Rien à faire aujourd’hui.') + '</p>')
    : '<div class="label">' + icon('calendar', 18) + tr('Today', 'Aujourd’hui') + '</div>' + (news ? '' : '<p class="t-free serif">' + tr('Nothing new.', 'Rien de nouveau.') + '</p>');
  return '<div class="card t-agenda"' + (C.REMINDERS || C.SHOPPING ? ' data-go-view="agenda"' : '') + '>' + head + news + '</div>';
}
function evRow(e, today) {
  const last = new Date(+e.end - 864e5);
  const multi = e.allDay && !sameDay(e.start, last);
  let when;
  if (multi) when = today ? tr('Until ', 'Jusqu’au ') + fmt.long(last) : tr(fmt.long(e.start) + ' to ' + fmt.long(last), 'Du ' + fmt.long(e.start) + ' au ' + fmt.long(last));
  else if (e.allDay) when = today ? tr('All day', 'Toute la journée') : cap(fmt.rel(e.start));
  else when = today ? fmt.time(e.start) + tr(' to ', ' à ') + fmt.time(e.end) : cap(fmt.rel(e.start)) + ' · ' + fmt.time(e.start);
  return '<li><i class="dot" style="background:' + e.cal.color + '"></i><div><b>' + esc(e.title) + '</b><span>' + when + (e.location && !/^zone /i.test(e.location) ? ' · ' + esc(e.location) : '') + '</span></div></li>';
}

function airHTML(m) {
  const night = (m === 'evening' || m === 'tomorrow') && C.ROOMS.some((r) => r.bedroom);
  // Bedrooms first in the evening: that is where the air matters for the night.
  const order = night ? C.ROOMS.slice().sort((a, b) => b.bedroom - a.bedroom) : C.ROOMS;
  const rooms = order.filter((r) => ha.ok(r.temp)).slice(0, 6).map((r) => {
    const co2 = r.co2 && ha.ok(r.co2) ? ha.num(r.co2) : null;
    const lvl = co2 != null ? airLevel(co2) : null;
    return '<li><span>' + esc(r.short || r.name) + '</span><b class="num">' + fmt.n(ha.num(r.temp), 1) + '°</b>' +
      '<em>' + (ha.ok(r.hum) ? icon('drop', 13) + fmt.n(ha.num(r.hum)) + tr('%', ' %') : '') + '</em>' +
      (lvl ? '<i class="co2p co2p--' + lvl.k + '">' + fmt.n(co2) + ' ppm</i>' : '<i></i>') + '</li>';
  }).join('');
  const stuffy = night && C.ROOMS.some((r) => r.bedroom && r.co2 && ha.num(r.co2) >= 800);
  const aer = stuffy ? '<p class="t-aer t-aer--warn">' + icon('air', 20) + tr('Air out bedrooms before bed', 'Aère les chambres avant de dormir') + '</p>'
    : ha.ok(C.AERATION) ? '<p class="t-aer">' + icon('air', 20) + esc(ha.val(C.AERATION)) + '</p>' : '';
  return '<button class="card t-air" data-go-view="maison"><div class="label">' + icon('thermo', 18) + (night ? tr('Bedrooms tonight', 'Chambres pour la nuit') : tr('Temperature & air', 'Températures & air')) + '</div>' + (rooms ? '<ul>' + rooms + '</ul>' : '<p class="empty">' + tr('Sensors unavailable', 'Capteurs indisponibles') + '</p>') + aer + '</button>';
}

// The card holds three rows of tiles; the light that rules them all is the last to go.
const TILES = 6;
function shownLights() {
  const lights = C.LIGHTS.filter((l) => ha.ok(l.id));
  if (lights.length <= TILES) return lights;
  const all = lights.filter((l) => l.id === C.ALL_LIGHTS);
  return lights.filter((l) => l.id !== C.ALL_LIGHTS).slice(0, TILES - all.length).concat(all);
}

function controlsHTML(m) {
  const lights = shownLights().map((l) =>
    '<div class="t-lt' + (ha.val(l.id) === 'on' ? ' is-on' : '') + '"><button class="tile" data-light="' + l.id + '"><b>' + esc(l.name) + '</b>' +
    (ha.val(l.id) === 'on' && ha.attr(l.id, 'brightness') != null ? '<span>' + Math.round(ha.attr(l.id, 'brightness') / 2.55) + tr('%', ' %') + '</span>' : '') + '</button>' +
    '<button class="t-lt-set" data-lights="' + l.id + '" aria-label="' + tr('Adjust', 'Régler') + '">' + icon('sliders', 20) + '</button></div>').join('');
  const usable = C.SCENES.filter((s) => ha.state(s.id) && ha.val(s.id) !== 'unavailable');
  const scenes = scenesFor(usable, m).map((s, i) =>
    '<button class="chip' + (i === 0 ? ' t-scene-main' : '') + '" data-scene="' + s.id + '">' + icon(s.icon, 22) + esc(s.name) + '</button>').join('');
  if (!C.LIGHTS.length) return '<div class="card t-ctrl"><div class="label">' + icon('home', 18) + tr('Scenes', 'Scènes') + '</div>' + (scenes ? '<div class="chips t-scenes">' + scenes + '</div>' : '<p class="empty">' + tr('Scenes unavailable', 'Scènes indisponibles') + '</p>') + '</div>';
  return '<div class="card t-ctrl"><div class="label">' + icon('bulb', 18) + tr('Lights', 'Lumières') + '</div>' + (lights ? '<div class="t-lights">' + lights + '</div>' : '<p class="empty">' + tr('Lights unavailable', 'Lumières indisponibles') + '</p>') +
    (scenes ? '<div class="chips t-scenes">' + scenes + '</div>' : '') + '</div>';
}

// Next departures at the stop of the home (the key of the transport API stays on the server).
let metro = null;
poll('metro', 30000, () => hub('/metro'), (d) => { metro = d; });

// Last result (or live score) and next fixture of the team.
let football = null;
poll('football', 60000, () => hub('/football'), (d) => { football = d; });

// Already sorted by the server: pickup and out for delivery first.
let parcels = [];
poll('parcels', 5 * 60000, () => hub('/colis', undefined, { base: C.PARCELS_URL }), (d) => { parcels = (d && d.parcels) || []; });

function parcelRow(p) {
  let kind = '', detail;
  if (p.status === 'Livré') { kind = 'ok'; detail = tr('Delivered', 'Livré') + (p.deliveredAt ? tr(' at ', ' à ') + fmt.time(new Date(p.deliveredAt)) : ''); }
  else if (p.status === 'À retirer') { kind = 'pickup'; detail = p.event || tr('To collect', 'À retirer'); }
  else if (p.status === 'En livraison') { kind = 'go'; detail = tr('Out for delivery today', 'En livraison aujourd’hui'); }
  else if (p.status === 'Incident') { kind = 'bad'; detail = tr('Issue', 'Incident') + (p.event ? ' · ' + p.event : ''); }
  else detail = p.status + (p.expected ? tr(' · due ', ' · prévu ') + fmt.rel(new Date(p.expected + 'T00:00:00')) : '');
  return '<li><i class="t-pk-ic' + (kind ? ' t-pk-ic--' + kind : '') + '">' + icon(kind === 'ok' ? 'check' : 'box', 18) + '</i>' +
    '<div><b>' + esc(p.label) + '</b><span>' + esc(detail) + (p.carrier ? ' · ' + esc(p.carrier) : '') + '</span></div></li>';
}
function parcelsHTML() {
  if (!parcels.length) return '';
  const more = parcels.length - 2;
  return '<div class="t-pk"><div class="label t-next-l">' + icon('box', 16) + tr('Parcels', 'Colis') + '</div><ul>' + parcels.slice(0, 2).map(parcelRow).join('') +
    (more > 0 ? '<li class="mute">+ ' + many(more, 'more', 'more', 'autre', 'autres') + '</li>' : '') + '</ul></div>';
}

function teamHTML(t) {
  return (t.logo ? '<img src="' + esc(t.logo) + '" alt="">' : '') + '<span class="' + (t.us ? 'is-us' : '') + '">' + esc(t.name) + '</span>';
}
function matchRow(m, kind) {
  const d = new Date(m.date);
  const pill = kind === 'live' ? '<i class="t-rm-p t-rm-p--live">' + esc(m.detail || tr('Live', 'Direct')) + '</i>'
    : kind === 'last' ? '<i class="t-rm-p t-rm-p--' + m.result + '">' + (tr({ W: 'W', D: 'D', L: 'L' }, { W: 'V', D: 'N', L: 'D' })[m.result] || '–') + '</i>'
    : '<i class="t-rm-p">' + fmt.time(d) + '</i>';
  const score = kind === 'next' ? '<em>–</em>' : '<b class="num">' + (m.home.score ?? '–') + '–' + (m.away.score ?? '–') + '</b>';
  const info = kind === 'next' ? esc(matchPlace(cap(fmt.rel(d)), m.league, m.venue))
    : esc(m.league) + (kind === 'live' ? '' : ' · ' + cap(fmt.rel(d)));
  return '<li class="t-rm-' + kind + '">' + pill + '<div><p class="t-rm-m">' + teamHTML(m.home) + score + teamHTML(m.away) + '</p><span>' + info + '</span></div></li>';
}
function footballHTML() {
  // The agenda card has no room for both: parcels win, except during a live match.
  if (!football || (parcels.length && !football.live)) return '';
  const rows = (football.live ? [matchRow(football.live, 'live')] : football.last ? [matchRow(football.last, 'last')] : [])
    .concat(football.next ? [matchRow(football.next, 'next')] : []);
  if (!rows.length) return '';
  return '<div class="t-rm"><div class="label t-next-l">' + icon('ball', 16) + esc(C.FOOTBALL.name) + '</div><ul>' + rows.join('') + '</ul></div>';
}

function tomorrowMorningHTML(m) {
  const day = focusDay(m), now = new Date();
  const first = eventsOn(day).filter((e) => !e.allDay && e.end > now)[0];
  const h8 = forecast.hourly.filter((h) => { const d = new Date(h.datetime); return sameDay(d, day) && d.getHours() === 8; })[0];
  const todos = sameDay(day, now) ? dueToday() : dueOn(day, false);
  const rows = (C.CALENDARS.length ? '<li>' + icon('calendar', 18) + (first ? '<b>' + fmt.time(first.start) + '</b> ' + esc(first.title) : tr('No appointments', 'Pas de rendez-vous')) + '</li>' : '') +
    (h8 ? '<li>' + weatherIcon(cond(h8.condition)[1], 20) + '<b>' + Math.round(h8.temperature) + '°</b>' + tr(' at 08:00', ' à 8 h') + '</li>' : '') +
    (C.REMINDERS ? '<li>' + icon('bell', 18) + (todos.length ? many(todos.length, 'reminder', 'reminders', 'rappel', 'rappels') : tr('No reminders', 'Aucun rappel')) + '</li>' : '');
  return rows ? '<div class="card t-tmw"><div class="label">' + icon('sunrise', 18) + (sameDay(day, now) ? tr('This morning', 'Ce matin') : tr('Tomorrow morning', 'Demain matin')) + '</div><ul>' + rows + '</ul></div>' : '';
}

function metroHTML(m) {
  if (!metro) return '';
  const now = Date.now();
  const deps = metro.departures.filter((d) => Date.parse(d.time) > now - 20000).slice(0, 3);
  const items = deps.map((d, i) => {
    const m = Math.max(0, Math.round((Date.parse(d.time) - now) / 60000));
    const dest = C.METRO.hideDestination.test(d.destination) ? '' : '<span>' + esc(d.destination) + '</span>';
    return '<li class="' + (i === 0 ? 'is-first' : '') + '"><b class="num">' + (m === 0 ? tr('due', 'à quai') : m) + '</b>' + (m === 0 ? '' : '<i>min</i>') + dest + '</li>';
  }).join('');
  const inc = (metro.incidents || [])[0];
  const alert = inc && inc.level === 'alert';
  const incHTML = inc ? '<p class="t-m-inc t-m-inc--' + inc.level + '">' + icon(alert ? 'x' : 'bell', 16) + '<span>' + esc(inc.text || inc.title) + '</span></p>' : '';
  const weekend = [0, 6].indexOf(new Date().getDay()) > -1;
  return '<div class="card t-metro' + (alert ? ' is-alert' : '') + (m === 'morning' && !weekend ? ' t-metro--rush' : '') + (weekend ? ' t-metro--weekend' : '') + '"><div class="label"><span class="t-m8">' + esc(C.METRO.badge) + '</span>' + esc(C.METRO.label) + '</div>' +
    (items ? '<ul>' + items + '</ul>' : '<p class="empty">' + tr('No departures listed', 'Aucun passage annoncé') + '</p>') + incHTML + '</div>';
}

function isPlaying() { return C.PLAYERS.some((p) => ha.val(p.id) === 'playing'); }

let painted = '';
function update(el) {
  const m = moment();
  // Bottom row: music only when it plays (or the evening, with playlists); metro except late.
  const cards = [[C.PLAYERS.length, miniPlayer], [C.MODES.length, modesHTML]];
  if (!isPlaying() && m !== 'evening') cards.reverse();
  const slots = cards.filter((c) => c[0]).map((c) => c[1]);
  const extra = m === 'tomorrow' ? tomorrowMorningHTML(m) : metroHTML(m);
  const slotA = slots[0], slotB = extra || (slots[1] && slots[1]());
  const has = {
    weather: C.WEATHER, agenda: C.CALENDARS.length || C.REMINDERS || C.FEATURES.parcels || C.FEATURES.football,
    air: C.ROOMS.some((r) => r.temp), ctrl: C.LIGHTS.length || C.SCENES.length, music: slotA, modes: extra || slots[1],
  };
  const grid = todayGrid(has);
  const html = '<div class="today today--' + m + '"' + (grid ? ' style="grid-template-columns:' + grid.columns + ';grid-template-rows:' + grid.rows + ';grid-template-areas:' + grid.areas.replace(/"/g, '\'') + '"' : '') + '>' +
    clockHTML() + (has.weather ? weatherHTML(m) : '') + homeStatusHTML() + (has.agenda ? agendaHTML(m) : '') + (has.air ? airHTML(m) : '') + (has.ctrl ? controlsHTML(m) : '') +
    (slotA ? '<div class="t-music">' + slotA() + '</div>' : '') + (slotB || '') +
    '</div>';
  if (html === painted) return;
  painted = html;
  el.innerHTML = html;
  fitAgenda(el);
  bind(el);
}

// Row heights vary (long titles, multi-day events), so trim what overflows once laid out.
function fitAgenda(el) {
  const card = $('.t-agenda', el);
  if (!card) return;
  const trimmable = () => {
    const next = $$('.t-evs--next li', card);
    return next.length > 1 ? next[next.length - 1] : $('.t-rm-last', card) || next[0];
  };
  while (card.scrollHeight > card.clientHeight + 1) {
    const victim = trimmable();
    if (!victim) break;
    const list = victim.parentElement;
    victim.remove();
    if (!list.children.length) { list.previousElementSibling?.remove(); list.remove(); }
  }
}

function bind(el) {
  $$('[data-light]', el).forEach((b) => b.addEventListener('click', () => toggleLight(b.dataset.light)));
  $$('[data-lights]', el).forEach((b) => b.addEventListener('click', () => openLights(b.dataset.lights)));
  $$('[data-scene]', el).forEach((b) => b.addEventListener('click', () => runScene(b.dataset.scene, b.textContent)));
  $$('[data-mode-toggle]', el).forEach((b) => b.addEventListener('click', () => {
    ha.call(b.dataset.modeToggle.split('.')[0], 'toggle', {}, { entity_id: b.dataset.modeToggle }).catch((e) => toast(e.message, { error: true }));
  }));
  $$('[data-todo]', el).forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    b.classList.add('is-on');
    completeItem(C.REMINDERS, b.dataset.todo).catch((e) => { b.classList.remove('is-on'); toast(e.message, { error: true }); });
  }));
  $$('[data-weather]', el).forEach((b) => b.addEventListener('click', openWeather));
  $$('[data-go-view]', el).forEach((b) => b.addEventListener('click', () => go(b.dataset.goView)));
  bindPlayer(el);
}

let pending = false;
function schedule() {
  if (pending) return;
  pending = true;
  setTimeout(() => { pending = false; refresh('today'); }, 300);
}
ha.onChange((id) => { if (id.charAt(0) === '_' || C.WATCHED.has(id)) schedule(); });
on('forecast', schedule);
on('calendar', schedule);
on('lists', schedule);
on('energy', schedule);
on('minute', schedule);

register('today', { show: (el) => { painted = ''; update(el); }, update });
