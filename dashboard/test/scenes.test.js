import { expect, test } from 'bun:test';
import { applyConfig, SCENES } from '../src/config.js';
import { scenesFor } from '../src/scenes.js';

const scene = (name, moments) => ({ id: 'scene.' + name, name, moments });
const shown = (scenes, moment) => { applyConfig({ scenes }); return scenesFor(SCENES, moment).map((s) => s.name); };

test('ranks give each moment its own order, two scenes at most', () => {
  const scenes = [
    scene('home', { morning: 2, day: 1, evening: 1, tomorrow: 3 }), scene('leave', { morning: 1, day: 2 }),
    scene('good_night', { evening: 3, tomorrow: 1 }), scene('bedroom', { evening: 2, tomorrow: 2 }),
  ];
  expect(shown(scenes, 'morning')).toEqual(['leave', 'home']);
  expect(shown(scenes, 'day')).toEqual(['home', 'leave']);
  expect(shown(scenes, 'evening')).toEqual(['home', 'bedroom']);
  expect(shown(scenes, 'tomorrow')).toEqual(['good_night', 'bedroom']);
  // One of them unavailable: the next one takes its place.
  expect(shown(scenes.filter((s) => s.name !== 'home'), 'evening')).toEqual(['bedroom', 'good_night']);
});

test('a plain list of moments keeps the order of the config', () => {
  const scenes = [scene('home', ['day', 'morning']), scene('leave', ['morning']), scene('good_night', ['evening'])];
  expect(shown(scenes, 'morning')).toEqual(['home', 'leave']);
  expect(shown(scenes, 'evening')).toEqual(['good_night']);
});

test('without moments a scene fits any of them, after the ranked ones', () => {
  expect(shown([scene('film'), scene('leave', { morning: 1 })], 'morning')).toEqual(['leave', 'film']);
  expect(shown([scene('film'), scene('leave', { morning: 1 })], 'evening')).toEqual(['film']);
  // Nothing planned for this moment: better two usual scenes than an empty card.
  expect(shown([scene('leave', ['morning'])], 'evening')).toEqual(['leave']);
});
