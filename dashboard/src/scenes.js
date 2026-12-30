const SHOWN = 2;

/** The scenes worth a button now: a scene without moments fits any of them, a rank wins over the order of the list. */
export function scenesFor(scenes, moment) {
  const rank = (s) => (s.moments && Number.isFinite(s.moments[moment]) ? s.moments[moment] : Infinity);
  const fit = scenes.filter((s) => !s.moments || moment in s.moments);
  const byRank = (a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b));
  return (fit.length ? fit.sort(byRank) : scenes).slice(0, SHOWN);
}
