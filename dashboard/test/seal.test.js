import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { Sealer } from '../../icloud/src/seal.ts';
import { newKey, seal } from '../src/seal.js';

test('what the frame seals is opened once by the iCloud service, and unreadable on the way', () => {
  const server = new Sealer(), key = server.publicKey();
  const a = seal(key, 'Lune-Bleue-42é'), b = seal(key, 'Lune-Bleue-42é');
  assert.notEqual(a.box, b.box);
  assert.equal(Buffer.from(a.box, 'base64').includes('Lune'), false);
  assert.equal(server.open(a), 'Lune-Bleue-42é');
  assert.throws(() => server.open(a));
});

test('the storage key has 32 random bytes', () => {
  assert.equal(Buffer.from(newKey(), 'base64').length, 32);
  assert.notEqual(newKey(), newKey());
});
