import * as ha from '../ha.js';
import { ASSISTANT, CALENDARS, PLACE, WEATHER } from '../config.js';
import { cond, forecast, upcoming } from '../data.js';
import { $, $$, esc, fmt, register, resetIdle, toast } from '../app.js';
import { icon } from '../icons.js';
import { hub } from '../hub.js';

// The assistant can run on another server than the one of this page.
const server = { base: ASSISTANT.url };
const messages = [];
let busy = false;

function bubbles() {
  if (!messages.length) {
    return '<div class="ag-intro"><div class="label">' + icon('sparkle', 18) + esc(ASSISTANT.name) + '</div>' +
      '<h2 class="serif ag-h">Demande-moi quelque chose sur la maison.</h2>' +
      '<div class="chips">' + ASSISTANT.suggestions.map((s) => '<button class="chip" data-suggest>' + esc(s) + '</button>').join('') + '</div></div>';
  }
  return messages.map((m) => '<div class="ag-msg ag-msg--' + m.role + (m.error ? ' is-error' : '') + '">' + esc(m.text).replace(/\n/g, '<br>') + '</div>').join('') +
    (busy ? '<div class="ag-msg ag-msg--assistant is-busy"><i></i><i></i><i></i></div>' : '');
}

function paint(el) {
  const log = $('.ag-log', el);
  log.innerHTML = bubbles();
  log.scrollTop = log.scrollHeight;
  $$('[data-suggest]', el).forEach((b) => b.addEventListener('click', () => send(el, b.textContent)));
  $('.ag-send', el).disabled = busy;
}

// What the frame already knows and HA's MCP tools do not expose (forecast, upcoming events).
function context() {
  const lines = ['Maintenant : ' + fmt.long(new Date()) + ', ' + fmt.time(new Date()) + '.'];
  if (ha.ok(WEATHER)) {
    const w = ha.state(WEATHER);
    lines.push('Météo actuelle' + (PLACE ? ' à ' + PLACE : '') + ' : ' + cond(w.state)[0].toLowerCase() + ', ' + Math.round(w.attributes.temperature) + ' °C.');
  }
  forecast.daily.slice(0, 5).forEach((d) => {
    const day = new Date(d.datetime);
    lines.push('Prévision ' + fmt.long(day) + ' : ' + cond(d.condition)[0].toLowerCase() + ', max ' + Math.round(d.temperature) + ' °C' +
      (d.templow != null ? ', min ' + Math.round(d.templow) + ' °C' : '') + (d.precipitation ? ', pluie ' + d.precipitation + ' mm' : '') + '.');
  });
  const evs = upcoming(8);
  if (CALENDARS.length) lines.push(evs.length ? 'Agenda à venir : ' + evs.map((e) => e.title + ' (' + e.cal.name + ', ' + fmt.rel(e.start) + (e.allDay ? '' : ' ' + fmt.time(e.start)) + ')').join(' ; ') + '.' : 'Agenda : rien de prévu dans les 45 prochains jours.');
  return lines.join('\n');
}

async function send(el, text) {
  text = (text || '').trim();
  if (!text || busy) return;
  messages.push({ role: 'user', text });
  busy = true;
  paint(el);
  try {
    const d = await hub('/agent', { text, context: context() }, server);
    messages.push({ role: 'assistant', text: d.text });
  } catch (e) {
    messages.push({ role: 'assistant', text: 'Je n’ai pas pu répondre : ' + e.message, error: true });
  }
  busy = false;
  resetIdle();
  paint(el);
}

function render(el) {
  el.innerHTML = '<div class="agent"><div class="ag-log"></div>' +
    '<form class="ag-form"><input class="ag-input" type="text" placeholder="Écris ta demande…" autocomplete="off">' +
    '<button class="ag-send" type="submit" aria-label="Envoyer">' + icon('send', 28) + '</button>' +
    '<button class="icon-btn ag-reset" type="button" aria-label="Nouvelle conversation">' + icon('undo', 24) + '</button></form></div>';
  const input = $('.ag-input', el);
  $('.ag-form', el).addEventListener('submit', (e) => { e.preventDefault(); const t = input.value; input.value = ''; input.blur(); send(el, t); });
  $('.ag-reset', el).addEventListener('click', async () => {
    messages.length = 0;
    paint(el);
    try { await hub('/agent/reset', {}, server); toast('Nouvelle conversation', { icon: 'undo' }); } catch (e) { /* hub offline: local reset is enough */ }
  });
  paint(el);
}

register('agent', { show: render });
