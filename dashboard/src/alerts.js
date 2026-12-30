import * as ha from './ha.js';
import * as C from './config.js';
import { banner, clearBanner, clearTakeover, esc, fmt, takeover } from './app.js';
import { settings } from './settings.js';

const DOOR_OPEN_MIN = 3;

// Generated chime, no audio file: louder pattern for leak/smoke than for a door left open.
let ctx = null;
export function chime(urgent) {
  if (!settings.alertSound) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = urgent ? [880, 660, 880, 660, 880] : [660, 880];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.28;
      o.frequency.value = f;
      o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + 0.26);
    });
  } catch (e) { /* no audio output */ }
}
const rung = {};
function ringOnce(key, urgent) { if (!rung[key]) { rung[key] = true; chime(urgent); } }

function check() {
  C.LEAKS.forEach((l) => {
    if (ha.val(l.id) === 'on') { takeover(l.id, { icon: 'drop', title: 'Fuite d’eau', sub: 'Le capteur « ' + esc(l.name) + ' » détecte de l’eau.' }); ringOnce(l.id, true); }
    else { clearTakeover(l.id); delete rung[l.id]; }
  });
  C.SMOKE.forEach((s) => {
    if (ha.val(s.id) === 'on') { takeover(s.id, { icon: 'smoke', title: 'Fumée', sub: C.SMOKE.length > 1 ? 'Le détecteur « ' + esc(s.name) + ' » s’est déclenché.' : 'Le détecteur de fumée s’est déclenché.' }); ringOnce(s.id, true); }
    else { clearTakeover(s.id); delete rung[s.id]; }
  });

  C.DOORS.forEach((d) => {
    const s = ha.state(d.id);
    if (!s || s.state !== 'on') { clearBanner(d.id); delete rung[d.id]; return; }
    const since = new Date(s.last_changed);
    const mins = (Date.now() - since) / 60000;
    if (mins >= DOOR_OPEN_MIN) { banner(d.id, { icon: 'door', title: esc(d.name) + ' ouverte', sub: 'Depuis ' + fmt.time(since) + ' (' + fmt.mins(mins) + ')' }); ringOnce(d.id, false); }
  });
}

ha.onChange((id) => { if (id.charAt(0) === '_' || C.WATCHED.has(id)) check(); });
setInterval(check, 30000);
