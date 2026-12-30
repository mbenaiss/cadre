import { expect, test } from 'bun:test';
import { bundleOf } from '../src/version.js';

test('finds the bundle of a published page', () => {
  expect(bundleOf('<script type="module" crossorigin src="http://192.0.2.10:8787/app/assets/index-BPJkxH-9.js"></script>')).toBe('index-BPJkxH-9.js');
  expect(bundleOf('<script type="module" crossorigin src="./assets/index-BPJkxH-9.js"></script>')).toBe('index-BPJkxH-9.js');
  expect(bundleOf('<script type="module" src="loader.js?v=1"></script>')).toBe('');
  expect(bundleOf('502 Bad Gateway')).toBe('');
});
