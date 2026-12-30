// Turns the photo list into slides. Pure functions, tested in test/slides.test.js.
import { tr } from './i18n.js';

const MONTHS = tr(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']);
const NUMBERS = tr(['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'],
  ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix']);
const DAY = 864e5;

export function shuffle(items, random) {
  random = random || Math.random;
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Taken around the same day of the year, at least ten months ago.
export function isMemory(photo, now) {
  if (now - photo.taken < 300 * DAY) return false;
  const d = new Date(photo.taken);
  const same = [-1, 0, 1].map((k) => Math.abs(new Date(now.getFullYear() + k, d.getMonth(), d.getDate()) - now));
  return Math.min(...same) <= 4 * DAY;
}

export function order(photos, mode, now, random) {
  if (mode === 'newest') return photos.slice().sort((a, b) => b.taken - a.taken);
  if (mode === 'oldest') return photos.slice().sort((a, b) => a.taken - b.taken);
  if (mode === 'memories') {
    const memories = photos.filter((p) => isMemory(p, now));
    return shuffle(memories, random).concat(shuffle(photos.filter((p) => !memories.includes(p)), random));
  }
  return shuffle(photos, random);
}

const isWide = (p) => p.w / p.h >= 1.1;

// layout: duo (portraits side by side), single (one at a time), full (always edge to edge).
export function buildSlides(photos, layout) {
  if (layout === 'full') return photos.map((p) => ({ kind: 'full', photos: [p] }));
  const slides = [];
  const waiting = [];
  for (const p of photos) {
    if (isWide(p)) { slides.push({ kind: 'full', photos: [p] }); continue; }
    if (layout === 'single') { slides.push({ kind: 'story', photos: [p] }); continue; }
    // The pair takes the place of its first photo, so the chosen order is kept.
    if (waiting.length) waiting.pop().photos.push(p);
    else { const s = { kind: 'duo', photos: [p] }; waiting.push(s); slides.push(s); }
  }
  if (waiting.length) waiting[0].kind = 'story';
  return slides;
}

export function slidesFor(photos, prefs, now, random) {
  const pinned = prefs.order === 'fixed' && photos.find((p) => p.name === prefs.pinned);
  if (pinned) return buildSlides([pinned], prefs.layout);
  return buildSlides(order(photos, prefs.order, now, random), prefs.layout);
}

export function ago(taken, now) {
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const then = new Date(taken);
  const days = Math.round((midnight(now) - midnight(then)) / DAY);
  if (days <= 0) return tr('Today', 'Aujourd’hui');
  if (days === 1) return tr('Yesterday', 'Hier');
  if (days < 7) return tr('This week', 'Cette semaine');
  if (days < 31) return days < 14 ? tr('Last week', 'La semaine dernière') : tr(Math.floor(days / 7) + ' weeks ago', 'Il y a ' + Math.floor(days / 7) + ' semaines');
  let months = (now.getFullYear() - then.getFullYear()) * 12 + now.getMonth() - then.getMonth();
  // "Il y a deux ans" a few days early reads better than "il y a 23 mois".
  if (months < 11) return months <= 1 ? tr('Last month', 'Le mois dernier') : tr((NUMBERS[months] || months) + ' months ago', 'Il y a ' + (NUMBERS[months] || months) + ' mois');
  const years = Math.max(1, Math.round(months / 12));
  return tr(years > 1 ? (NUMBERS[years] || years) + ' years ago' : 'A year ago',
    'Il y a ' + (NUMBERS[years] || years) + (years > 1 ? ' ans' : ' an'));
}

export function caption(photos, now) {
  const first = new Date(photos[0].taken);
  const months = photos.map((p) => { const d = new Date(p.taken); return MONTHS[d.getMonth()] + ' ' + d.getFullYear(); });
  const sameDay = photos.every((p) => new Date(p.taken).toDateString() === first.toDateString());
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  if (sameDay) return { title: ago(photos[0].taken, now), date: (first.getDate() === 1 ? tr('1', '1er') : first.getDate()) + ' ' + months[0] };
  if (months.every((m) => m === months[0])) return { title: ago(photos[0].taken, now), date: cap(months[0]) };
  return { title: '', date: cap(months.join(tr(' and ', ' et '))) };
}

export function byMonth(photos) {
  const groups = [];
  for (const p of photos.slice().sort((a, b) => b.taken - a.taken)) {
    const d = new Date(p.taken);
    const title = MONTHS[d.getMonth()].charAt(0).toUpperCase() + MONTHS[d.getMonth()].slice(1) + ' ' + d.getFullYear();
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.photos.push(p);
    else groups.push({ title, photos: [p] });
  }
  return groups;
}
