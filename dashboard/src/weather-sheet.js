import * as ha from './ha.js';
import * as C from './config.js';
import { cap, esc, fmt, sheet } from './app.js';
import { icon, weatherIcon } from './icons.js';
import { cond, forecast } from './data.js';
import { vigilance, vigilanceLabel } from './vigilance.js';
import { tr } from './i18n.js';

const DIRS = tr(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']);
const dir = (deg) => (deg == null ? '' : DIRS[Math.round(deg / 45) % 8]);

function aqiLabel(v) {
  if (v <= 50) return [tr('Good', 'Bon'), 'ok'];
  if (v <= 100) return [tr('Fair', 'Moyen'), 'mid'];
  if (v <= 150) return [tr('Poor', 'Médiocre'), 'mid'];
  return [tr('Bad', 'Mauvais'), 'bad'];
}

function tile(ic, label, value, sub) {
  return '<div class="wx-tile">' + icon(ic, 20) + '<span>' + label + '</span><b class="num">' + value + '</b>' + (sub ? '<em>' + sub + '</em>' : '') + '</div>';
}

function html() {
  const w = ha.state(C.WEATHER), a = w.attributes;
  const [label, ic] = cond(w.state);
  const vig = vigilance(ha.val(C.VIGILANCE));
  const num = (id) => (ha.ok(id) ? ha.num(id) : null);
  const tiles = [
    a.wind_speed != null && tile('wind', tr('Wind', 'Vent'), Math.round(a.wind_speed) + ' km/h', dir(a.wind_bearing) + (a.wind_gust_speed ? tr(' · gusts ', ' · rafales ') + Math.round(a.wind_gust_speed) : '')),
    a.humidity != null && tile('drop', tr('Humidity', 'Humidité'), a.humidity + tr('%', ' %')),
    C.RAIN_CHANCE && tile('rain', tr('Chance of rain', 'Risque de pluie'), (num(C.RAIN_CHANCE) ?? '–') + tr('%', ' %'), num(C.DAILY_RAIN) ? fmt.n(num(C.DAILY_RAIN), 1) + tr(' mm today', ' mm aujourd’hui') : ''),
    C.UV && tile('sun', tr('UV index', 'Indice UV'), num(C.UV) ?? '–', num(C.UV) >= 6 ? tr('high', 'élevé') : num(C.UV) >= 3 ? tr('moderate', 'modéré') : tr('low', 'faible')),
    C.CLOUDS && tile('cloud', tr('Clouds', 'Nuages'), (num(C.CLOUDS) ?? '–') + tr('%', ' %')),
    a.pressure != null && tile('thermo', tr('Pressure', 'Pression'), Math.round(a.pressure) + ' hPa'),
  ].filter(Boolean);

  const hours = forecast.hourly.slice(0, 12).map((h, i) => {
    const d = new Date(h.datetime);
    return '<li class="' + (i === 0 ? 'is-now' : '') + '"><span>' + (i === 0 ? tr('Now', 'Maint.') : tr(String(d.getHours()).padStart(2, '0') + ':00', d.getHours() + ' h')) + '</span>' + weatherIcon(cond(h.condition)[1], 28) +
      '<b class="num">' + Math.round(h.temperature) + '°</b><i>' + (h.precipitation ? fmt.n(h.precipitation, 1) + ' mm' : '') + '</i></li>';
  }).join('');

  const days = forecast.daily.slice(0, 7);
  const lo = Math.min.apply(null, days.map((d) => d.templow ?? d.temperature)), hi = Math.max.apply(null, days.map((d) => d.temperature));
  const daily = days.map((d, i) => {
    const dt = new Date(d.datetime), min = d.templow ?? d.temperature;
    const left = (min - lo) / (hi - lo || 1) * 100, width = Math.max(6, (d.temperature - min) / (hi - lo || 1) * 100);
    return '<li><span>' + (i === 0 ? tr('Today', 'Aujourd’hui') : cap(fmt.day(dt))) + '</span>' + weatherIcon(cond(d.condition)[1], 26) +
      '<em class="num">' + Math.round(min) + '°</em><div class="wx-range"><i style="left:' + left + '%;width:' + width + '%"></i></div><b class="num">' + Math.round(d.temperature) + '°</b>' +
      '<small>' + (d.precipitation ? fmt.n(d.precipitation, 1) + ' mm' : '') + '</small></li>';
  }).join('');

  const aqi = num(C.AIR_QUALITY);
  const pollens = C.POLLENS.filter((p) => num(p.id) > 0).map((p) => esc(p.name) + ' ' + fmt.n(num(p.id), 1)).join(' · ');
  // The sun entity comes with Home Assistant itself.
  const sun = (a) => (ha.attr('sun.sun', a) ? fmt.time(new Date(ha.attr('sun.sun', a))) : '–');
  const extras = '<div class="wx-extras">' +
    (aqi != null ? '<div class="wx-tile"><span>' + icon('air', 18) + esc(C.AIR_QUALITY_LABEL) + '</span><b class="num">' + aqi + '</b><em class="co2p co2p--' + aqiLabel(aqi)[1] + '">' + aqiLabel(aqi)[0] + '</em></div>' : '') +
    (C.POLLEN || C.POLLENS.length ? '<div class="wx-tile"><span>' + icon('sparkle', 18) + tr('Pollen', 'Pollens') + '</span><b class="num">' + (num(C.POLLEN) ?? '–') + '</b><em>' + (pollens || tr('nothing notable', 'aucun notable')) + '</em></div>' : '') +
    '<div class="wx-tile"><span>' + icon('sunrise', 18) + tr('Sun', 'Soleil') + '</span><b class="num">' + sun('next_rising') + ' · ' + sun('next_setting') + '</b><em>' + tr('rise · set', 'lever · coucher') + '</em></div>' +
    '</div>';

  return '<div class="wx-top">' + weatherIcon(ic, 76) + '<div class="wx-now"><b class="num">' + Math.round(a.temperature) + '°</b><span>' + label +
    (a.apparent_temperature != null ? tr(' · feels like ', ' · ressenti ') + Math.round(a.apparent_temperature) + '°' : '') + '</span></div>' +
    (vig ? '<span class="chip wx-vig wx-vig--' + vig + '">' + vigilanceLabel(vig) + '</span>' : '') + '</div>' +
    (tiles.length ? '<div class="wx-tiles" style="grid-template-columns:repeat(' + tiles.length + ',1fr)">' + tiles.join('') + '</div>' : '') +
    (hours ? '<div class="label wx-l">' + tr('Next few hours', 'Prochaines heures') + '</div><ul class="wx-hours">' + hours + '</ul>' : '') +
    '<div class="wx-cols">' + (daily ? '<div><div class="label wx-l">' + tr('7 days', '7 jours') + '</div><ul class="wx-days">' + daily + '</ul></div>' : '') + extras + '</div>';
}

export function openWeather() {
  if (!ha.ok(C.WEATHER)) return;
  sheet('<div class="label">' + icon('cloud', 18) + tr('Weather', 'Météo') + (C.PLACE ? ' · ' + esc(C.PLACE) : '') + '</div><div class="wx-body">' + html() + '</div>', { cls: 'sheet--weather' });
}
