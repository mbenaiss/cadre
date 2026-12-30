import * as ha from './ha.js';
import { CALENDARS, WEATHER } from './config.js';
import { addDays, dayStart, emit, every } from './app.js';

// ------------------------------------------------------------ weather
export const CONDITIONS = {
  'clear-night': ['Nuit claire', 'moon'], cloudy: ['Couvert', 'cloud'], exceptional: ['Exceptionnel', 'bolt'],
  fog: ['Brouillard', 'fog'], hail: ['Grêle', 'snow'], lightning: ['Orage', 'storm'], 'lightning-rainy': ['Orage et pluie', 'storm'],
  partlycloudy: ['Éclaircies', 'partly'], pouring: ['Averses', 'rain'], rainy: ['Pluie', 'rain'], snowy: ['Neige', 'snow'],
  'snowy-rainy': ['Pluie et neige', 'snow'], sunny: ['Ensoleillé', 'sun'], windy: ['Venteux', 'wind'], 'windy-variant': ['Venteux', 'wind'],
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
  return { cal, title: e.summary || 'Sans titre', location: e.location || '', start, end, allDay };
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
