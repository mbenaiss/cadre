// Every text of the interface is written twice, side by side: tr('Lights', 'Lumières').
// The language is fixed for the life of the page, so texts can also be module constants. It comes from the server
// (« language » in /config); before the first answer, from the browser.
const KEY = 'wallframe.language';
const pick = (v) => (/^fr/i.test(v || '') ? 'fr' : v ? 'en' : '');

function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }

export const LANG = pick(stored()) || pick(globalThis.navigator && navigator.language) || 'en';
/** For dates and numbers. British, for the 24-hour clock of the design. */
export const LOCALE = LANG === 'fr' ? 'fr-FR' : 'en-GB';

export const tr = (en, fr) => (LANG === 'fr' ? fr : en);
/** 21.5 as it is written in the language: « 21,5 » or « 21.5 ». */
export const decimal = (v) => (LANG === 'fr' ? String(v).replace('.', ',') : String(v));
/** many(2, 'light', 'lights', 'lumière', 'lumières'): zero is singular in French and plural in English. */
export const many = (n, one, more, un, plusieurs) => n + ' ' + (LANG === 'fr' ? (n < 2 ? un : plusieurs) : (n === 1 ? one : more));

/** Keeps the language for the next load. True when the page has to load again to show it. */
export function keepLanguage(language) {
  const next = pick(language);
  if (!next || next === LANG) return false;
  try { localStorage.setItem(KEY, next); } catch (e) { return false; }
  return stored() === next;
}
