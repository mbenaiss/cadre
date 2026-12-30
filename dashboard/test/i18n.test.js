import { expect, test } from 'bun:test';
import { LANG, LOCALE, decimal, keepLanguage, many, tr } from '../src/i18n.js';

test('texts, numbers and plurals follow the language of the page', () => {
  const fr = LANG === 'fr';
  expect(tr('Lights', 'Lumières')).toBe(fr ? 'Lumières' : 'Lights');
  expect(LOCALE).toBe(fr ? 'fr-FR' : 'en-GB');
  expect(decimal(21.5)).toBe(fr ? '21,5' : '21.5');
  expect([0, 1, 2].map((n) => many(n, 'light', 'lights', 'lumière', 'lumières'))).toEqual(fr ? ['0 lumière', '1 lumière', '2 lumières'] : ['0 lights', '1 light', '2 lights']);
});

test('the page loads again only for another language that could be kept', () => {
  const before = globalThis.localStorage, kept = new Map(), other = LANG === 'fr' ? 'en' : 'fr';
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } };
  expect([undefined, null, '', LANG].map(keepLanguage)).toEqual([false, false, false, false]);
  expect(keepLanguage(other)).toBe(true);
  expect(kept.get('wallframe.language')).toBe(other);
  // Without storage, loading again would change nothing, for ever.
  globalThis.localStorage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  expect(keepLanguage(other)).toBe(false);
  globalThis.localStorage = before;
});
