// Frame preferences, stored on the device (they describe this screen, not the house).
const KEY = 'wallframe.settings';
const VERSION = 2;
const DEFAULTS = {
  v: VERSION,
  theme: 'papier',        // papier | lilas | sauge | sombre | auto
  brightness: 'auto',     // auto | 10..100
  alertSound: true,
  idleHome: 60,           // seconds before going back to Aujourd'hui
  idleAmbient: 180,       // seconds before the slideshow / clock, 0 = never
  nightStart: 22,
  nightEnd: 6,
  nightMode: 'dim',       // dim | off | none
  autoWake: true,         // leave the slideshow on presence, door, lights or a jump in room light
  morningStart: 6,        // Aujourd'hui switches to the departure layout
  dayStart: 8,
  tomorrowStart: 20,      // ...and to tomorrow's agenda and weather
  photoOrder: 'random',   // random | memories | newest | oldest | fixed
  photoPinned: '',        // photo shown when the order is fixed
  photoSeconds: 20,
  photoLayout: 'duo',     // duo | single | full
  photoInfo: 'all',       // all | time | none
  photoFade: true,
};

function load() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { /* unreadable: defaults */ }
  // v2: wake-up at 6 h, so night ends at 6 and the day layout starts at 8.
  if (!saved.v || saved.v < 2) { delete saved.nightEnd; delete saved.dayStart; }
  return Object.assign({}, DEFAULTS, saved, { v: VERSION });
}
export const settings = load();

const listeners = [];
export function onSettings(fn) { listeners.push(fn); }
export function setSetting(k, v) {
  settings[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* storage disabled: keep in memory */ }
  listeners.forEach((fn) => fn(k));
}

export function isNightHour() {
  if (settings.nightMode === 'none') return false;
  const h = new Date().getHours(), s = settings.nightStart, e = settings.nightEnd;
  return s > e ? (h >= s || h < e) : (h >= s && h < e);
}

// Moment of the day that drives the Aujourd'hui layout.
export function moment(d) {
  const h = (d || new Date()).getHours();
  if (h >= settings.tomorrowStart || h < settings.morningStart) return 'tomorrow';
  if (h < settings.dayStart) return 'morning';
  if (h < 18) return 'day';
  return 'evening';
}

export function resolvedTheme() {
  if (settings.theme !== 'auto') return settings.theme;
  const h = new Date().getHours();
  return h >= 19 || h < 7 ? 'sombre' : 'papier';
}

const K = () => window.WallframeKiosk;
export const kiosk = {
  has: (fn) => !!(K() && K()[fn]),
  call: (fn, ...a) => { try { return K() && K()[fn] ? K()[fn](...a) : null; } catch (e) { return null; } },
};
