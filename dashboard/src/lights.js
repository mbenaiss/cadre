import * as ha from './ha.js';
import { ALL_LIGHTS, LIGHTS, ROOMS } from './config.js';
import { $, esc, sheet, toast } from './app.js';
import { icon } from './icons.js';
import { tr } from './i18n.js';

// Lights with a panel, by the full name of their room; members come from the group's own entity_id list in HA.
export const LIGHT_ROOMS = {};
LIGHTS.forEach((l) => { LIGHT_ROOMS[l.id] = { name: l.name }; });
ROOMS.forEach((r) => { if (r.light) LIGHT_ROOMS[r.light] = { name: r.name }; });
if (ALL_LIGHTS) LIGHT_ROOMS[ALL_LIGHTS] = { name: tr('Whole home', 'Toute la maison') };
const LEVELS = [10, 30, 50, 75, 100];
const WARMTH = [[tr('Warm', 'Chaude'), 2700], [tr('Neutral', 'Neutre'), 4000], [tr('Cool', 'Froide'), 6000]];
const fail = (e) => toast(e.message, { error: true, icon: 'x' });

const dimmable = (id) => (ha.attr(id, 'supported_color_modes') || []).some((m) => m !== 'onoff');
const tunable = (id) => (ha.attr(id, 'supported_color_modes') || []).indexOf('color_temp') > -1;
const pct = (id) => { const b = ha.attr(id, 'brightness'); return b == null ? 0 : Math.round(b / 2.55); };

let box = null;
let groupId = null;

function levelsHTML(id) {
  const on = ha.val(id) === 'on';
  const cur = on ? pct(id) : 0;
  // Highlight the closest preset to the actual brightness.
  const near = on ? LEVELS.reduce((a, b) => (Math.abs(b - cur) < Math.abs(a - cur) ? b : a)) : -1;
  return '<div class="lg-levels">' + LEVELS.map((l) => '<button class="lg-lv' + (l === near ? ' is-on' : '') + '" data-l="bri" data-id="' + id + '" data-v="' + l + '">' + l + tr('%', ' %') + '</button>').join('') + '</div>';
}

function panelHTML() {
  const room = LIGHT_ROOMS[groupId];
  const on = ha.val(groupId) === 'on';
  const members = (ha.attr(groupId, 'entity_id') || []).filter((m) => ha.state(m));
  let html = '<div class="label">' + icon('bulb', 18) + tr('Lights', 'Lumières') + '</div>' +
    '<div class="lg-top"><h2 class="sheet-h">' + esc(room.name) + '</h2>' +
    '<button class="lg-power' + (on ? ' is-on' : '') + '" data-l="toggle" data-id="' + groupId + '">' + icon('bulb', 24) + (on ? tr('Turn off', 'Éteindre') : tr('Turn on', 'Allumer')) + '</button></div>';
  if (dimmable(groupId)) html += '<div class="label lg-l">' + tr('Brightness', 'Intensité') + (on ? ' · ' + pct(groupId) + tr('%', ' %') : '') + '</div>' + levelsHTML(groupId);
  if (tunable(groupId)) {
    const k = ha.attr(groupId, 'color_temp_kelvin');
    html += '<div class="label lg-l">' + tr('Colour', 'Teinte') + '</div><div class="lg-warm">' + WARMTH.map((w) =>
      '<button class="lg-w lg-w--' + w[1] + (on && k && Math.abs(k - w[1]) < 700 ? ' is-on' : '') + '" data-l="ct" data-id="' + groupId + '" data-v="' + w[1] + '">' + w[0] + '</button>').join('') + '</div>';
  }
  if (members.length > 1 && groupId !== ALL_LIGHTS) {
    html += '<div class="label lg-l">' + tr('Lamps', 'Lampes') + '</div><ul class="lg-list">' + members.map((m) => {
      const s = ha.state(m);
      const off = s.state === 'unavailable';
      const mon = s.state === 'on';
      return '<li class="' + (off ? 'is-off' : '') + '"><button class="lg-one' + (mon ? ' is-on' : '') + '" data-l="toggle" data-id="' + m + '"' + (off ? ' disabled' : '') + '>' + icon('bulb', 22) +
        '<span><b>' + esc(s.attributes.friendly_name || m) + '</b><i>' + (off ? tr('offline', 'hors ligne') : mon ? (dimmable(m) ? pct(m) + tr('%', ' %') : tr('on', 'allumée')) : tr('off', 'éteinte')) + '</i></span></button>' +
        (!off && dimmable(m) ? '<div class="lg-mini">' + [25, 60, 100].map((l) => '<button data-l="bri" data-id="' + m + '" data-v="' + l + '">' + l + '</button>').join('') + '</div>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  return html;
}

function paint() {
  if (!box || !box.isConnected) { box = null; return; }
  $('.lg-body', box).innerHTML = panelHTML();
}

function act(b) {
  const id = b.dataset.id, v = b.dataset.v;
  let p;
  if (b.dataset.l === 'toggle') p = ha.call('light', 'toggle', {}, { entity_id: id });
  else if (b.dataset.l === 'bri') p = ha.call('light', 'turn_on', { brightness_pct: parseInt(v, 10) }, { entity_id: id });
  else if (b.dataset.l === 'ct') p = ha.call('light', 'turn_on', { color_temp_kelvin: parseInt(v, 10) }, { entity_id: id });
  if (p) p.catch(fail);
}

export function openLights(id) {
  if (!LIGHT_ROOMS[id]) return;
  groupId = id;
  sheet('<div class="lg-body"></div>', {
    cls: 'sheet--lights',
    onMount: (b) => {
      box = b;
      paint();
      b.addEventListener('click', (e) => { const t = e.target.closest('[data-l]'); if (t && !t.disabled) act(t); });
    },
    onClose: () => { box = null; },
  });
}

ha.onChange((id) => { if (box && id.indexOf('light.') === 0) paint(); });
