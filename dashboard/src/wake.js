// Brings the frame out of the slideshow/clock when someone is likely in front of it.
// The frame has no camera or motion sensor: it relies on HA signals and its own light sensor.
import * as ha from './ha.js';
import { ALL_LIGHTS, DOORS, PRESENCE } from './config.js';
import { mode, resetIdle } from './app.js';
import { kiosk, settings } from './settings.js';
import { stopAmbient } from './views/photos.js';

// The first door of the config is the front door: the others also open to air a room, with nobody in front of the frame.
const DOOR = DOORS.length ? DOORS[0].id : '';
const LUX_JUMP = 2.5;
const LUX_MIN = 15;

function wake() {
  if (!settings.autoWake) return;
  resetIdle();
  if (mode === 'ambient') stopAmbient();
}

ha.onChange((id) => {
  const s = ha.state(id);
  if (!s || s.state !== 'on') return;
  if (PRESENCE.includes(id) || id === DOOR || (id.indexOf('light.') === 0 && id !== ALL_LIGHTS)) wake();
});

// Room light switched on: ambient light jumps well above its recent level.
let base = null;
setInterval(() => {
  const lux = kiosk.call('lux');
  if (lux == null || lux < 0) return;
  if (base != null && lux >= LUX_MIN && lux > base * LUX_JUMP) wake();
  base = base == null ? lux : base * 0.8 + lux * 0.2;
}, 2000);
