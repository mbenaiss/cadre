import { expect, test } from 'bun:test';
import { tr } from '../src/i18n.js';
import { vigilance, vigilanceLabel } from '../src/vigilance.js';

test('weather alert levels are the same whatever the sensor language', () => {
  expect(['green', 'yellow', 'orange', 'red'].map(vigilance)).toEqual(['vert', 'jaune', 'orange', 'rouge']);
  expect(['Vert', 'Jaune', 'Rouge'].map(vigilance)).toEqual(['vert', 'jaune', 'rouge']);
  expect(['unavailable', undefined, null].map(vigilance)).toEqual([null, null, null]);
});

test('the label is written in the language of the page, agreeing with « vigilance » in French', () => {
  expect([vigilanceLabel('vert'), vigilanceLabel('orange')]).toEqual([tr('Green alert', 'Vigilance verte'), tr('Orange alert', 'Vigilance orange')]);
});
