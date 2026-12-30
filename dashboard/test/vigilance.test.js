import { expect, test } from 'bun:test';
import { vigilance, vigilanceLabel } from '../src/vigilance.js';

test('weather alert levels are shown in French whatever the sensor language', () => {
  expect(['green', 'yellow', 'orange', 'red'].map(vigilance)).toEqual(['vert', 'jaune', 'orange', 'rouge']);
  expect(['Vert', 'Jaune', 'Rouge'].map(vigilance)).toEqual(['vert', 'jaune', 'rouge']);
  expect(['unavailable', undefined, null].map(vigilance)).toEqual([null, null, null]);
});

test('the label agrees with « vigilance »', () => {
  expect([vigilanceLabel('vert'), vigilanceLabel('orange')]).toEqual(['Vigilance verte', 'Vigilance orange']);
});
