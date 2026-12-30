// Loaded before the tests to run them as on a French screen: `bun test --preload ./test/french.js`.
const kept = new Map([['wallframe.language', 'fr']]);
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
