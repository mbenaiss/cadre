import { beforeEach, expect, test } from 'bun:test';
import * as C from '../src/config.js';
import { tr } from '../src/i18n.js';

const full = {
  rooms: [
    { name: 'Salon', areas: ['salon'], temp: 'sensor.salon_temperature', hum: 'sensor.salon_humidity', co2: 'sensor.salon_co2', pm: 'sensor.salon_pm25', light: 'light.salon' },
    { name: 'Chambre de Zoé', short: 'Zoé', areas: ['chambre_zoe'], temp: 'sensor.zoe_temperature' },
    { name: 'Mezzanine', areas: [], bedroom: true },
  ],
  calendars: [{ id: 'calendar.famille', name: 'Famille', color: '#E5261E' }, { id: 'calendar.ecole' }],
  weather: { entity: 'weather.maison', place: 'Nantes', nextRain: 'sensor.next_rain', alert: 'sensor.alert', uv: 'sensor.uv', rainChance: 'sensor.rain_chance', dailyRain: 'sensor.daily_rain',
    clouds: 'sensor.clouds', airQuality: 'sensor.air_quality', airQualityLabel: 'Air à Nantes', pollen: 'sensor.pollen', pollens: [{ id: 'sensor.pollen_birch', name: 'Bouleau' }],
    chips: [{ label: 'Piscine', entity: 'sensor.pool_temperature', when: 'binary_sensor.pool_open' }, { entity: 'sensor.tide' }, { label: 'Marée', entity: 'sensor.tide', when: 'pas une entité' }] },
  airing: 'sensor.airing',
  scenes: [{ id: 'scene.leave', name: 'Je sors', icon: 'door', moments: { morning: 1, day: 2 } }, { id: 'scene.night', name: 'Bonne nuit', moments: ['evening'] }, { id: 'scene.film', name: 'Film' }],
  lights: [{ id: 'light.salon', name: 'Salon' }], allLights: 'light.all',
  modes: [{ id: 'input_boolean.away', name: 'Mode absent' }, { id: 'input_boolean.holidays', name: 'Vacances', icon: 'sun' }],
  doors: [{ id: 'binary_sensor.front_door', name: 'Porte d’entrée', short: 'Entrée' }],
  leaks: [{ id: 'binary_sensor.sink_leak', name: 'Évier' }],
  smoke: [{ id: 'binary_sensor.hall_smoke', name: 'Couloir' }, { id: 'binary_sensor.kitchen_smoke', name: 'Cuisine' }],
  presence: ['binary_sensor.hall_motion'],
  health: { ignore: 'printer', mute: 'led_strip', lowBattery: 20, backup: 'sensor.last_backup' },
  energy: { today: 'sensor.energy_today', index: 'sensor.meter_index', power: 'sensor.meter_power', subscription: 'sensor.meter_subscription' },
  purifier: { name: 'Purificateur du salon', fan: 'fan.purifier', climate: 'climate.purifier' }, vacuum: 'vacuum.robot',
  todo: { reminders: 'todo.reminders', shopping: 'todo.shopping' },
  music: { configEntry: '01HMUSIC', players: [{ id: 'media_player.salon', name: 'Salon' }, { id: 'media_player.tv', name: 'Télé', native: true }],
    playlists: [{ name: 'Dimanche matin', label: 'Dimanche', volume: 30, shuffle: true }, { name: 'Berceuses' }], playlistScript: 'script.play_playlist' },
  voice: { stt: 'stt.whisper' },
  servers: { servicesUrl: 'http://192.0.2.10:3002/' },
  metro: { badge: '8', label: 'Bastille → Nation', hideDestination: 'nation' },
  football: { name: 'FC Nantes' },
  assistant: { url: 'http://192.0.2.11:8787/', suggestions: ['Ferme les volets'] },
  parcels: { url: 'http://192.0.2.11:8787' },
  features: { photos: true, metro: true, football: true, homelab: true, proxmox: true, assistant: true, parcels: true },
};
beforeEach(() => C.applyConfig({}));

test('a full config fills everything and keeps every tab', () => {
  C.applyConfig(full);
  expect(C.emptyTabs()).toEqual([]);
  expect(C.ROOMS.map((r) => [r.name, r.short, r.bedroom])).toEqual([['Salon', '', false], ['Chambre de Zoé', 'Zoé', true], ['Mezzanine', '', true]]);
  expect(C.CALENDARS.map((k) => [k.name, /^#[0-9A-F]{6}$/i.test(k.color)])).toEqual([['Famille', true], ['ecole', true]]);
  expect([C.WEATHER, C.PLACE, C.AIR_QUALITY_LABEL, C.POLLENS[0].name]).toEqual(['weather.maison', 'Nantes', 'Air à Nantes', 'Bouleau']);
  expect(C.LIGHTS.map((l) => l.name)).toEqual(['Salon', tr('All', 'Tout')]);
  expect(C.SMOKE).toHaveLength(2);
  expect(C.WEATHER_CHIPS).toEqual([{ id: 'sensor.pool_temperature', label: 'Piscine', when: 'binary_sensor.pool_open' }, { id: 'sensor.tide', label: '', when: '' }]);
  expect(C.MODES.map((m) => m.icon)).toEqual(['away', 'sun']);
  expect([C.IGNORE_HEALTH.test('sensor.printer_ink'), C.MUTED_HEALTH.test('light.led_strip'), C.LOW_BATTERY_PCT]).toEqual([true, true, 20]);
  expect(C.PLAYLISTS).toEqual([{ name: 'Dimanche matin', label: 'Dimanche', volume: 30, shuffle: true }, { name: 'Berceuses', label: 'Berceuses', volume: null, shuffle: false }]);
  expect([C.PLAYLIST_SCRIPT, C.SERVICES_URL, C.ASSISTANT.url, C.PARCELS_URL]).toEqual(['play_playlist', 'http://192.0.2.10:3002/', 'http://192.0.2.11:8787', 'http://192.0.2.11:8787']);
  expect([C.METRO.badge, C.METRO.hideDestination.test('Nation'), C.FOOTBALL.name]).toEqual(['8', true, 'FC Nantes']);
  expect(['sensor.salon_co2', 'light.all', 'sensor.pollen_birch', 'sensor.pool_temperature', 'binary_sensor.pool_open', 'binary_sensor.kitchen_smoke', 'todo.reminders'].every((id) => C.WATCHED.has(id))).toBe(true);
});

test('a minimal config hides the rest', () => {
  C.applyConfig({ rooms: [{ name: 'Salon', areas: ['salon'], temp: 'sensor.salon_temperature' }], weather: { entity: 'weather.maison' }, lights: [{ id: 'light.salon', name: 'Salon' }], features: { photos: true } });
  expect(C.emptyTabs()).toEqual(['agenda', 'music', 'servers', 'agent']);
  expect([C.UV, C.NEXT_RAIN, C.VACUUM, C.PURIFIER.fan, C.ALL_LIGHTS]).toEqual(['', '', '', '', '']);
  expect(C.LIGHTS).toHaveLength(1);
  expect([...C.WATCHED].sort()).toEqual(['light.salon', 'sensor.salon_temperature', 'weather.maison']);
});

test('an empty or broken config leaves a page that works', () => {
  for (const config of [undefined, null, {}, [], 'oops', { rooms: 'salon', lights: [null, 3, { name: 'sans id' }], calendars: {}, health: { ignore: '(' }, weather: { entity: 12 }, features: null }]) {
    C.applyConfig(full);
    C.applyConfig(config);
    expect(C.emptyTabs()).toEqual(['agenda', 'music', 'photos', 'servers', 'agent']);
    expect([C.ROOMS, C.LIGHTS, C.SMOKE, C.PLAYERS, C.SCENES, C.CALENDARS]).toEqual([[], [], [], [], [], []]);
    expect(C.WATCHED.size).toBe(0);
    expect([C.IGNORE_HEALTH.test('sensor.iphone_battery'), C.MUTED_HEALTH.test('sensor.anything')]).toEqual([true, false]);
    expect([C.ASSISTANT.name, C.FOOTBALL.name, C.METRO.label]).toEqual(['Assistant', 'Football', tr('Metro', 'Métro')]);
  }
});

test('ids that could break out of the markup are refused', () => {
  C.applyConfig({ lights: [{ id: 'light.salon" onclick="x', name: 'Salon' }], servers: { servicesUrl: 'javascript:alert(1)' } });
  expect([C.LIGHTS, C.SERVICES_URL]).toEqual([[], '']);
});

test('the same config in another key order is the same config', () => {
  expect(C.configText({ a: 1, b: { c: [1, 2], d: 'x' } })).toBe(C.configText({ b: { d: 'x', c: [1, 2] }, a: 1 }));
  expect(C.configText({ lights: ['a', 'b'] })).not.toBe(C.configText({ lights: ['b', 'a'] }));
});

test('the example of the repository fills every block', async () => {
  C.applyConfig(await Bun.file(new URL('../../config.example.json', import.meta.url)).json());
  expect(C.emptyTabs()).toEqual([]);
  expect([C.ROOMS, C.LIGHTS, C.SCENES, C.MODES, C.DOORS, C.LEAKS, C.SMOKE, C.PLAYERS, C.PLAYLISTS, C.CALENDARS, C.POLLENS].every((l) => l.length > 0)).toBe(true);
});
