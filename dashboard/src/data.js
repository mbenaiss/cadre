import * as ha from './ha.js';
import { CALENDARS, WEATHER } from './config.js';
import { addDays, dayStart, emit, every } from './app.js';
import { tr } from './i18n.js';

// ------------------------------------------------------------ weather
export const CONDITIONS = {
  'clear-night': [tr('Clear night', 'Nuit claire'), 'moon'], cloudy: [tr('Cloudy', 'Couvert'), 'cloud'], exceptional: [tr('Exceptional', 'Exceptionnel'), 'bolt'],
  fog: [tr('Fog', 'Brouillard'), 'fog'], hail: [tr('Hail', 'Grêle'), 'snow'], lightning: [tr('Storm', 'Orage'), 'storm'], 'lightning-rainy': [tr('Thunderstorm', 'Orage et pluie'), 'storm'],
  partlycloudy: [tr('Sunny spells', 'Éclaircies'), 'partly'], pouring: [tr('Showers', 'Averses'), 'rain'], rainy: [tr('Rain', 'Pluie'), 'rain'], snowy: [tr('Snow', 'Neige'), 'snow'],
  'snowy-rainy': [tr('Sleet', 'Pluie et neige'), 'snow'], sunny: [tr('Sunny', 'Ensoleillé'), 'sun'], windy: [tr('Windy', 'Venteux'), 'wind'], 'windy-variant': [tr('Windy', 'Venteux'), 'wind'],
};
export const cond = (c) => CONDITIONS[c] || [c || '–', 'cloud'];

export const forecast = { hourly: [], daily: [] };
if (WEATHER) ha.onConnect(() => {
  ['hourly', 'daily'].forEach((type) => {
    ha.subscribe({ type: 'weather/subscribe_forecast', forecast_type: type, entity_id: WEATHER }, (ev) => {
      forecast[type] = (ev && ev.forecast) || [];
      emit('forecast');
    }).catch((e) => console.warn('forecast', type, e));
  });
});

// ------------------------------------------------------------ calendars
export let events = [];
let loaded = false;
export const calendarsLoaded = () => loaded;

export function toEvent(cal, e) {
  const allDay = !e.start.dateTime;
  const start = allDay ? new Date(e.start.date + 'T00:00:00') : new Date(e.start.dateTime);
  const end = allDay ? new Date(e.end.date + 'T00:00:00') : new Date(e.end.dateTime);
  return { cal, title: e.summary || tr('Untitled', 'Sans titre'), location: e.location || '', start, end, allDay };
}

export async function loadCalendars() {
  const from = dayStart(new Date());
  const to = addDays(from, 45);
  const lists = await Promise.all(CALENDARS.filter((c) => ha.state(c.id)).map((c) =>
    ha.calendarEvents(c.id, from, to).then((l) => l.map((e) => toEvent(c, e))).catch(() => [])));
  events = [].concat.apply([], lists).sort((a, b) => a.start - b.start);
  loaded = true;
  emit('calendar');
}
ha.onConnect(() => { loadCalendars(); });
every(10 * 60 * 1000, () => { if (ha.isConnected()) loadCalendars(); });

// Any date range, for the month view (the default load only covers the next 45 days).
export async function fetchRange(from, to) {
  const lists = await Promise.all(CALENDARS.filter((c) => ha.state(c.id)).map((c) =>
    ha.calendarEvents(c.id, from, to).then((l) => l.map((e) => toEvent(c, e))).catch(() => [])));
  return [].concat.apply([], lists).sort((a, b) => a.start - b.start);
}

export function eventsOn(day) {
  const s = dayStart(day), e = addDays(s, 1);
  return events.filter((ev) => ev.start < e && ev.end > s);
}
export function upcoming(limit) {
  const now = new Date();
  return events.filter((ev) => ev.end > now).slice(0, limit || 20);
}
