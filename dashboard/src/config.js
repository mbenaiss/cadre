import { tr } from './i18n.js';

// The home, as described by GET /config. Every key is optional: what is missing stays empty here and its block is hidden.
// These are live bindings filled by applyConfig(), which runs before any view is loaded.

export let ROOMS, CALENDARS, SCENES, LIGHTS, ALL_LIGHTS, MODES, DOORS, LEAKS, SMOKE, PRESENCE;
export let WEATHER, PLACE, NEXT_RAIN, VIGILANCE, UV, RAIN_CHANCE, DAILY_RAIN, CLOUDS, AIR_QUALITY, AIR_QUALITY_LABEL, POLLEN, POLLENS, WEATHER_CHIPS, AERATION;
export let IGNORE_HEALTH, MUTED_HEALTH, LOW_BATTERY_PCT, BACKUP;
export let ENERGY_TODAY, ENERGY_INDEX, POWER_VA, SUBSCRIPTION_A;
export let PURIFIER, VACUUM, REMINDERS, SHOPPING;
export let MA_ENTRY, PLAYERS, PLAYLISTS, PLAYLIST_SCRIPT, STT;
export let SERVICES_URL, METRO, FOOTBALL, ASSISTANT, PARCELS_URL, FEATURES;
/** Every entity id of the config: views only re-render when one of these changes. */
export let WATCHED;

const COLORS = ['#E5261E', '#2F6FED', '#3B3934', '#00A36C', '#7A3FD1', '#00A3B4', '#FF9500'];
const NEVER = /(?!)/;
// Phones drain and go offline by design: never worth a warning.
const PHONES = /iphone|ipad|_battery_level$/;
const ENTITY = /^[a-z_]+\.[a-z0-9_]+$/;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const text = (v, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : fallback);
const entity = (v) => (typeof v === 'string' && ENTITY.test(v) ? v : '');
const page = (v) => (/^https?:\/\//.test(text(v)) ? text(v) : '');
const url = (v) => page(v).replace(/\/+$/, '');
const list = (v, map) => (Array.isArray(v) ? v.map(map).filter(Boolean) : []);
const regex = (v, fallback) => { try { return text(v) ? new RegExp(v, 'i') : fallback; } catch (e) { console.warn('config', e.message); return fallback; } };
const named = (v) => { const o = obj(v), id = entity(o.id); return id ? { ...o, id, name: text(o.name, id.split('.')[1].replace(/_/g, ' ')) } : null; };

function room(v) {
  const o = obj(v), name = text(o.name);
  if (!name) return null;
  const r = { name, short: text(o.short), areas: list(o.areas, (a) => text(a)), bedroom: typeof o.bedroom === 'boolean' ? o.bedroom : /chambre|bedroom|nursery/i.test(name) };
  ['temp', 'hum', 'co2', 'pm', 'light'].forEach((k) => { r[k] = entity(o[k]); });
  return r;
}

// "moments" is a plain list (the order of the scenes decides) or the rank of the scene at each moment.
function moments(v) {
  if (Array.isArray(v)) return Object.fromEntries(v.map((m) => [m, null]));
  return v && typeof v === 'object' ? v : null;
}

function watch(v, into) {
  if (typeof v === 'string') { if (ENTITY.test(v)) into.add(v); }
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => watch(x, into));
  return into;
}

export function applyConfig(json) {
  const c = obj(json);

  ROOMS = list(c.rooms, room);
  CALENDARS = list(c.calendars, named).map((k, i) => ({ ...k, color: /^#[0-9a-f]{6}$/i.test(k.color) ? k.color : COLORS[i % COLORS.length] }));
  SCENES = list(c.scenes, named).map((s) => ({ ...s, icon: text(s.icon, 'sparkle'), moments: moments(s.moments) }));
  ALL_LIGHTS = entity(c.allLights);
  LIGHTS = list(c.lights, named);
  if (ALL_LIGHTS && !LIGHTS.some((l) => l.id === ALL_LIGHTS)) LIGHTS.push({ id: ALL_LIGHTS, name: tr('All', 'Tout') });
  MODES = list(c.modes, named).map((m) => ({ ...m, icon: text(m.icon, 'away') }));
  DOORS = list(c.doors, named);
  LEAKS = list(c.leaks, named);
  SMOKE = list(c.smoke, named);
  PRESENCE = list(c.presence, entity);

  const w = obj(c.weather);
  WEATHER = entity(w.entity);
  PLACE = text(w.place);
  NEXT_RAIN = entity(w.nextRain);
  VIGILANCE = entity(w.alert);
  UV = entity(w.uv);
  RAIN_CHANCE = entity(w.rainChance);
  DAILY_RAIN = entity(w.dailyRain);
  CLOUDS = entity(w.clouds);
  AIR_QUALITY = entity(w.airQuality);
  AIR_QUALITY_LABEL = text(w.airQualityLabel, tr('Air quality', 'Qualité de l’air'));
  POLLEN = entity(w.pollen);
  POLLENS = list(w.pollens, named);
  WEATHER_CHIPS = list(w.chips, (v) => {
    const o = obj(v), id = entity(o.entity), when = entity(o.when);
    // A mistyped condition must not leave the chip on all year.
    return id && (when || o.when == null) ? { id, label: text(o.label), when } : null;
  });
  AERATION = entity(c.airing);

  const h = obj(c.health);
  IGNORE_HEALTH = regex(h.ignore, PHONES);
  MUTED_HEALTH = regex(h.mute, NEVER);
  LOW_BATTERY_PCT = Number.isFinite(h.lowBattery) ? h.lowBattery : 35;
  BACKUP = entity(h.backup);

  const e = obj(c.energy);
  ENERGY_TODAY = entity(e.today);
  ENERGY_INDEX = entity(e.index);
  POWER_VA = entity(e.power);
  SUBSCRIPTION_A = entity(e.subscription);

  const p = obj(c.purifier);
  PURIFIER = { name: text(p.name, tr('Purifier', 'Purificateur')) };
  ['fan', 'climate', 'osc', 'night', 'focus', 'filter'].forEach((k) => { PURIFIER[k] = entity(p[k]); });
  VACUUM = entity(c.vacuum);
  REMINDERS = entity(obj(c.todo).reminders);
  SHOPPING = entity(obj(c.todo).shopping);

  const m = obj(c.music);
  MA_ENTRY = text(m.configEntry);
  PLAYERS = list(m.players, named);
  PLAYLISTS = list(m.playlists, (v) => {
    const o = obj(v), name = text(o.name);
    return name ? { name, label: text(o.label, name), volume: Number.isFinite(o.volume) ? o.volume : null, shuffle: !!o.shuffle } : null;
  });
  PLAYLIST_SCRIPT = text(m.playlistScript).replace(/^script\./, '');
  STT = entity(obj(c.voice).stt);

  SERVICES_URL = page(obj(c.servers).servicesUrl);
  METRO = { badge: text(obj(c.metro).badge, 'M'), label: text(obj(c.metro).label, tr('Metro', 'Métro')), hideDestination: regex(obj(c.metro).hideDestination, NEVER) };
  FOOTBALL = { name: text(obj(c.football).name, 'Football') };
  const a = obj(c.assistant);
  ASSISTANT = {
    name: text(a.name, 'Assistant'), url: url(a.url),
    suggestions: Array.isArray(a.suggestions) ? list(a.suggestions, (s) => text(s))
      : tr(['What’s the weather tomorrow?', 'Which lights are on?', 'Turn off all the lights', 'Which room is the warmest?'],
        ['Quel temps fera-t-il demain ?', 'Quelles lumières sont allumées ?', 'Éteins toutes les lumières', 'Quelle est la pièce la plus chaude ?']),
  };
  PARCELS_URL = url(obj(c.parcels).url);
  FEATURES = {};
  ['photos', 'metro', 'football', 'homelab', 'proxmox', 'assistant', 'parcels'].forEach((k) => { FEATURES[k] = obj(c.features)[k] === true; });

  WATCHED = watch([ROOMS, CALENDARS, WEATHER, NEXT_RAIN, VIGILANCE, UV, RAIN_CHANCE, DAILY_RAIN, CLOUDS, AIR_QUALITY, POLLEN, POLLENS, WEATHER_CHIPS, AERATION, SCENES, LIGHTS,
    MODES, DOORS, LEAKS, SMOKE, PRESENCE, BACKUP, ENERGY_TODAY, POWER_VA, SUBSCRIPTION_A, PURIFIER, VACUUM, REMINDERS, SHOPPING, PLAYERS], new Set());
}
applyConfig({});

/** Tabs of the rail that would have nothing to show. */
export function emptyTabs() {
  const has = {
    agenda: CALENDARS.length || REMINDERS || SHOPPING,
    music: PLAYERS.length,
    photos: FEATURES.photos,
    servers: FEATURES.proxmox || SERVICES_URL,
    agent: FEATURES.assistant,
  };
  return Object.keys(has).filter((k) => !has[k]);
}

/** Same text for the same config, whatever the order of its keys. */
export const configText = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
