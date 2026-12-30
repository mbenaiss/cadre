import { expect, test } from 'bun:test';
import { applyEntities } from '../src/ha-states.js';

const salon = 'light.salon', porte = 'binary_sensor.front_door';
const start = () => {
  const states = {};
  applyEntities(states, { a: { [salon]: { s: 'on', a: { friendly_name: 'Salon', brightness: 180 }, c: '01K', lc: 1798376146.5 }, [porte]: { s: 'off', a: {}, c: '01K', lc: 1798370000 } } });
  return states;
};

test('the first event holds every entity', () => {
  const states = start();
  expect(states[salon]).toEqual({ entity_id: salon, state: 'on', attributes: { friendly_name: 'Salon', brightness: 180 }, last_changed: 1798376146500 });
});

test('a change keeps what it does not mention', () => {
  const states = start();
  expect(applyEntities(states, { c: { [salon]: { '+': { a: { brightness: 90 }, lu: 1798376200 } } } })).toEqual([salon]);
  expect(states[salon]).toMatchObject({ state: 'on', attributes: { friendly_name: 'Salon', brightness: 90 }, last_changed: 1798376146500 });
  applyEntities(states, { c: { [salon]: { '+': { s: 'off', lc: 1798376300 }, '-': { a: ['brightness'] } } } });
  expect(states[salon]).toMatchObject({ state: 'off', attributes: { friendly_name: 'Salon' }, last_changed: 1798376300000 });
});

test('a removed entity is forgotten', () => {
  const states = start();
  expect(applyEntities(states, { r: [porte] })).toEqual([porte]);
  expect(states[porte]).toBeUndefined();
});
