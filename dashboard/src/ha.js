import { applyEntities } from './ha-states.js';
import { tr } from './i18n.js';

// Home Assistant client: one WebSocket for live states, services and forecasts; REST for calendars.

// The page can be injected into a document from another origin: the server is where this script comes from.
export const API_URL = import.meta.env.PROD ? new URL(import.meta.url).origin : location.origin;

const HUB_TOKEN = 'wallframe.hubToken', REFUSED = 'wallframe.hubTokenRefused';
const stored = (key) => { try { return localStorage.getItem(key) || ''; } catch (e) { return ''; } };
const store = (key, value) => { try { localStorage.setItem(key, value); } catch (e) { /* storage disabled: kept in memory */ } };

// Outside the kiosk there is no bridge, and the current app has no token methods.
function bridge(name) {
  try { return String((window.WallframeKiosk && window.WallframeKiosk[name] && window.WallframeKiosk[name]()) || ''); } catch (e) { return ''; }
}

let paired = '';
export function hubToken() {
  const own = bridge('hubToken');
  // The app may still hold a token that the server no longer accepts: the one from the pairing screen wins.
  return own && own !== stored(REFUSED) ? own : paired || stored(HUB_TOKEN);
}
export function setHubToken(token) {
  const own = bridge('hubToken');
  if (own) store(REFUSED, own);
  paired = token;
  store(HUB_TOKEN, token);
}

// A frame that holds a Home Assistant token talks to it directly: its alerts survive a stopped server.
export const DIRECT = !!bridge('haToken');
export const HA_URL = DIRECT ? location.origin : API_URL + '/ha';
export const token = () => (DIRECT ? bridge('haToken') : hubToken());

const states = {};
const listeners = new Set();
const pending = new Map();
let ws = null;
let msgId = 0;
let connected = false;
let retry = 1000;
let onConnectCbs = [];
let onRefusedCb = () => {};

export function allStates() { return states; }
export function state(id) { return states[id] || null; }
export function val(id) { const s = states[id]; return s ? s.state : null; }
export function attr(id, a) { const s = states[id]; return s ? s.attributes[a] : undefined; }
export function num(id) { const v = parseFloat(val(id)); return isNaN(v) ? null : v; }
export function ok(id) { const v = val(id); return v != null && v !== 'unavailable' && v !== 'unknown'; }
export function isConnected() { return connected; }
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function onConnect(fn) { onConnectCbs.push(fn); if (connected) fn(); }
export function onRefused(fn) { onRefusedCb = fn; }

function emit(id) { listeners.forEach((fn) => fn(id)); }

const subs = new Map();

function send(msg, onEvent) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== 1) { reject(new Error(tr('Home Assistant unreachable', 'Home Assistant injoignable'))); return; }
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    if (onEvent) subs.set(id, onEvent);
    ws.send(JSON.stringify(Object.assign({ id }, msg)));
  });
}

export function subscribe(msg, cb) { return send(msg, cb); }

export function connect() {
  const url = HA_URL.replace(/^http/, 'ws') + '/api/websocket';
  ws = new WebSocket(url);
  ws.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    (Array.isArray(data) ? data : [data]).forEach(receive);
  };
  const receive = (m) => {
    if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: token() }));
    else if (m.type === 'auth_ok') boot();
    else if (m.type === 'auth_invalid') { console.error('HA auth invalid'); ws.close(); onRefusedCb(); }
    else if (m.type === 'result') {
      const p = pending.get(m.id);
      if (p) { pending.delete(m.id); m.success ? p.resolve(m.result) : p.reject(new Error(m.error && m.error.message)); }
    } else if (m.type === 'event') {
      const cb = subs.get(m.id);
      if (cb) cb(m.event);
    }
  };
  ws.onclose = () => {
    connected = false;
    pending.forEach((p) => p.reject(new Error(tr('Connection lost', 'Connexion perdue'))));
    pending.clear(); subs.clear();
    emit('__connection');
    setTimeout(connect, retry);
    retry = Math.min(retry * 2, 30000);
  };
}

async function boot() {
  Object.keys(states).forEach((id) => delete states[id]);
  send({ type: 'supported_features', features: { coalesce_messages: 1 } }).catch(() => {});
  await send({ type: 'subscribe_entities' }, (ev) => {
    const ids = applyEntities(states, ev);
    if (connected) { ids.forEach(emit); return; }
    // The first event holds every entity.
    connected = true; retry = 1000;
    emit('__connection');
    emit('__all');
    onConnectCbs.forEach((fn) => fn());
  });
}

export function call(domain, service, data, target) {
  const msg = { type: 'call_service', domain, service, service_data: data || {} };
  if (target) msg.target = target;
  return send(msg);
}

export function callWithResponse(domain, service, data, target) {
  const msg = { type: 'call_service', domain, service, service_data: data || {}, return_response: true };
  if (target) msg.target = target;
  return send(msg).then((r) => r.response);
}

export function rpc(msg) { return send(msg); }

export async function calendarEvents(entityId, start, end) {
  const q = '?start=' + encodeURIComponent(start.toISOString()) + '&end=' + encodeURIComponent(end.toISOString());
  const r = await fetch(HA_URL + '/api/calendars/' + entityId + q, { headers: { Authorization: 'Bearer ' + token() } });
  if (!r.ok) throw new Error(tr('calendar ' + entityId + ': ' + r.status, 'agenda ' + entityId + ' : ' + r.status));
  return r.json();
}
