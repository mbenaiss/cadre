import { expect, test } from 'bun:test';
import { bareTitle, folderOf, matchPlace, sensorName, shortTime, sourceName } from '../src/labels.js';
import { tr } from '../src/i18n.js';

const own = (album) => ({ library: 'PrimarySync', album });

test('an album in a folder is named without it', () => {
  const a = own('Événements iPhoto/Anniversaire de Zoé');
  expect([folderOf(a), sourceName(a)]).toEqual(['Événements iPhoto', 'Anniversaire de Zoé']);
  const deep = own('Voyages/Italie/Rome');
  expect([folderOf(deep), sourceName(deep)]).toEqual(['Voyages/Italie', 'Rome']);
});

test('other albums keep their name', () => {
  expect([folderOf(own('Mariage')), sourceName(own('Mariage'))]).toEqual(['', 'Mariage']);
  const shared = { library: 'SharedAlbums', album: 'Noël 24/12' };
  expect([folderOf(shared), sourceName(shared)]).toEqual(['', 'Noël 24/12']);
  expect(sourceName(own('Favorites'))).toBe(tr('My favourites', 'Mes favoris'));
  expect(sourceName({ library: 'SharedLibrary', album: 'Favorites' })).toBe(tr('Shared favourites', 'Favoris partagés'));
});

test('calendar cells: short hour, no leading emoji', () => {
  expect(shortTime(new Date(2026, 11, 28, 6, 0))).toBe(tr('6:00', '6\u00a0h'));
  expect(shortTime(new Date(2026, 11, 28, 18, 5))).toBe('18:05');
  expect(bareTitle('🏋️ Full body (Matrix)')).toBe('Full body (Matrix)');
  expect(bareTitle('5 km avec Julie')).toBe('5 km avec Julie');
  expect(bareTitle('🎄')).toBe('🎄');
});

test('the stadium goes when the line is too long', () => {
  expect(matchPlace('Dimanche', 'LaLiga', 'Santiago Bernabéu')).toBe('Dimanche · LaLiga · Santiago Bernabéu');
  expect(matchPlace('Dimanche 3 janvier', 'LaLiga', 'Santiago Bernabéu')).toBe('Dimanche 3 janvier · LaLiga');
  expect(matchPlace('Demain', 'LaLiga', null)).toBe('Demain · LaLiga');
});

test('sensors: device name removed, English translated for French', () => {
  expect(sensorName('Prise du bureau Consumption', 'Prise du bureau')).toBe(tr('Consumption', 'Consommation'));
  expect(sensorName('Prise du bureau Puissance', 'Prise du bureau')).toBe('Puissance');
  expect(sensorName('Multiprise', 'Multiprise')).toBe('Multiprise');
});
