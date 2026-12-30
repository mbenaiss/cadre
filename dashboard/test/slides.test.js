import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { ago, buildSlides, byMonth, caption, isMemory, order, slidesFor } from '../src/slides.js';

const now = new Date(2026, 11, 27, 16, 42);
const photo = (name, taken, w, h) => ({ name, taken: +taken, w: w || 1536, h: h || 2048 });
const plage = photo('plage', new Date(2024, 9, 14, 9, 35));
const foret = photo('foret', new Date(2024, 9, 16, 12, 47));
const lac = photo('lac', new Date(2026, 7, 14), 2048, 1536);
const noel = photo('noel', new Date(2023, 11, 25));
const all = [plage, foret, lac, noel];
const names = (slides) => slides.map((s) => s.kind + ':' + s.photos.map((p) => p.name).join('+'));

test('portraits go in pairs, landscapes fill the screen, a lone portrait gets its own page', () => {
  assert.deepEqual(names(buildSlides(all, 'duo')), ['duo:plage+foret', 'full:lac', 'story:noel']);
  assert.deepEqual(names(buildSlides(all, 'single')), ['story:plage', 'story:foret', 'full:lac', 'story:noel']);
  assert.deepEqual(names(buildSlides([plage], 'full')), ['full:plage']);
});

test('order', () => {
  assert.deepEqual(order(all, 'newest', now).map((p) => p.name), ['lac', 'foret', 'plage', 'noel']);
  assert.deepEqual(order(all, 'oldest', now).map((p) => p.name), ['noel', 'plage', 'foret', 'lac']);
  assert.equal(order(all, 'memories', now)[0].name, 'noel');
  assert.deepEqual(order(all, 'random', now).map((p) => p.name).sort(), ['foret', 'lac', 'noel', 'plage']);
});

test('memories cross the new year and ignore recent photos', () => {
  assert.equal(isMemory(photo('reveillon', new Date(2024, 0, 1)), new Date(2026, 11, 30)), true);
  assert.equal(isMemory(photo('hier', new Date(2026, 11, 26)), now), false);
});

test('a fixed photo is the only slide, and the slideshow resumes when it is gone', () => {
  const prefs = { order: 'fixed', pinned: 'lac', layout: 'duo' };
  assert.deepEqual(names(slidesFor(all, prefs, now)), ['full:lac']);
  assert.equal(slidesFor([plage, foret], prefs, now).length, 1);
  assert.equal(slidesFor([plage, foret], prefs, now)[0].kind, 'duo');
});

test('ages read like a person would say them', () => {
  assert.equal(ago(+new Date(2026, 11, 27, 1), now), 'Aujourd’hui');
  assert.equal(ago(+new Date(2026, 11, 26, 23), now), 'Hier');
  assert.equal(ago(+new Date(2026, 8, 20), now), 'Il y a trois mois');
  assert.equal(ago(+new Date(2025, 11, 30), now), 'Il y a un an');
  assert.equal(ago(plage.taken, now), 'Il y a deux ans');
});

test('captions of a pair', () => {
  assert.deepEqual(caption([plage], now), { title: 'Il y a deux ans', date: '14 octobre 2024' });
  assert.deepEqual(caption([plage, foret], now), { title: 'Il y a deux ans', date: 'Octobre 2024' });
  assert.deepEqual(caption([plage, noel], now), { title: '', date: 'Octobre 2024 et décembre 2023' });
});

test('gallery months, newest first', () => {
  assert.deepEqual(byMonth(all).map((g) => [g.title, g.photos.length]), [['Août 2026', 1], ['Octobre 2024', 2], ['Décembre 2023', 1]]);
});
