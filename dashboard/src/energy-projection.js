// Pure helpers for the "unusual consumption" alert, tested without Home Assistant.

const UNUSUAL_RATIO = 1.4;
const MIN_HOUR = 6;

export function median(xs) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Usual consumption between `now`'s clock time and midnight, averaged over the given past days.
// A linear extrapolation turns a midday oven peak into a doubled day; the evening load is what actually remains.
export function usualRest(now, days, hours) {
  const minute = now.getHours() * 60 + now.getMinutes();
  const rests = days.map((d) => {
    const day = new Date(d.start).toDateString();
    const pts = hours.filter((h) => new Date(h.start).toDateString() === day);
    if (pts.length < 20) return null;
    return pts.reduce((a, h) => {
      const start = new Date(h.start).getHours() * 60;
      const left = Math.min(60, Math.max(0, start + 60 - minute));
      return a + h.change * left / 60;
    }, 0);
  }).filter((r) => r != null);
  return rests.length ? rests.reduce((a, r) => a + r, 0) / rests.length : null;
}

// days: complete past days ({start, change}), oldest first; hours: hourly changes covering them.
export function projectDay(todayKwh, now, days, hours) {
  const past = days.slice(-7);
  if (todayKwh == null || past.length < 4) return null;
  const minute = now.getHours() * 60 + now.getMinutes();
  const rest = usualRest(now, past, hours);
  const projected = rest != null ? todayKwh + rest : todayKwh * 1440 / Math.max(minute, 1);
  return { projected, usual: median(past.map((p) => p.change)) };
}

export function unusualDay(todayKwh, now, days, hours) {
  if (now.getHours() < MIN_HOUR) return null;
  const p = projectDay(todayKwh, now, days, hours);
  return p && p.projected > p.usual * UNUSUAL_RATIO ? p : null;
}
