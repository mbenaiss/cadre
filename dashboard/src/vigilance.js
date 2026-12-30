import { tr } from './i18n.js';

// Météo-France answers in English or in French depending on the integration version.
const LEVELS = { green: 'vert', yellow: 'jaune', orange: 'orange', red: 'rouge', vert: 'vert', jaune: 'jaune', rouge: 'rouge' };

const EN = { vert: 'Green', jaune: 'Yellow', orange: 'Orange', rouge: 'Red' };

/** Shown to people: « Orange alert », « Vigilance orange ». */
export const vigilanceLabel = (level) => tr(EN[level] + ' alert', 'Vigilance ' + (level === 'vert' ? 'verte' : level));

/** 'vert' | 'jaune' | 'orange' | 'rouge', or null when the sensor says nothing usable. */
export const vigilance = (state) => LEVELS[String(state ?? '').toLowerCase()] || null;
