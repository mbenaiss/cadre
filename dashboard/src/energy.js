// Electricity cost from the index of the meter and the price set in HA's Energy dashboard.
import * as ha from './ha.js';
import * as C from './config.js';
import { emit, every } from './app.js';
import { unusualDay } from './energy-projection.js';
import { LOCALE } from './i18n.js';

const INDEX = C.ENERGY_INDEX;
export const energy = { fixedPrice: null, priceEntity: null, days: [], hours: [], months: [] };

async function load() {
  if (!INDEX && !C.ENERGY_TODAY) return;
  try {
    const prefs = await ha.rpc({ type: 'energy/get_prefs' });
    const grid = (prefs.energy_sources || []).filter((s) => s.type === 'grid')[0];
    energy.fixedPrice = grid ? grid.number_energy_price : null;
    energy.priceEntity = grid ? grid.entity_energy_price : null;
    if (!INDEX) { emit('energy'); return; }
    const start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - 8);
    const monthStart = new Date(start.getFullYear(), new Date().getMonth() - 1, 1);
    const [d, h, m] = await Promise.all([
      ha.rpc({ type: 'recorder/statistics_during_period', start_time: start.toISOString(), period: 'day', statistic_ids: [INDEX], types: ['change'] }),
      ha.rpc({ type: 'recorder/statistics_during_period', start_time: start.toISOString(), period: 'hour', statistic_ids: [INDEX], types: ['change'] }),
      ha.rpc({ type: 'recorder/statistics_during_period', start_time: monthStart.toISOString(), period: 'month', statistic_ids: [INDEX], types: ['change'] }),
    ]);
    energy.days = (d[INDEX] || []).filter((p) => p.change != null && p.change > 0);
    energy.hours = (h[INDEX] || []).filter((p) => p.change != null && p.change >= 0);
    energy.months = (m[INDEX] || []).filter((p) => p.change != null);
    emit('energy');
  } catch (e) { console.warn('energy', e); }
}
ha.onConnect(load);
every(15 * 60 * 1000, () => { if (ha.isConnected()) load(); });

export const price = () => (energy.fixedPrice != null ? energy.fixedPrice : energy.priceEntity ? ha.num(energy.priceEntity) : null);
export const euros = (kwh) => (price() == null || kwh == null ? null : kwh * price());
export const fmtEuro = (v) => (v == null ? '–' : v.toLocaleString(LOCALE, { style: 'currency', currency: 'EUR' }));
export const todayKwh = () => ha.num(C.ENERGY_TODAY);

export function weekKwh() {
  const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - 6);
  return energy.days.filter((p) => p.start >= +since && new Date(p.start).toDateString() !== new Date().toDateString())
    .reduce((a, p) => a + p.change, 0) + (todayKwh() || 0);
}
export function monthKwh(offset) {
  const now = new Date(), target = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const p = energy.months.filter((x) => new Date(x.start).getMonth() === target.getMonth() && new Date(x.start).getFullYear() === target.getFullYear())[0];
  return p ? p.change : null;
}

export function unusual() {
  const today = new Date().toDateString();
  const past = energy.days.filter((p) => new Date(p.start).toDateString() !== today);
  return unusualDay(todayKwh(), new Date(), past, energy.hours);
}
