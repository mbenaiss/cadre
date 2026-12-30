// Wording that depends on nothing but its input: no page, no Home Assistant.

// iCloud albums kept in a folder are named « Folder/Album » (the service writes a slash inside a name as U+2215).
export const folderOf = (s) => (s.library === 'PrimarySync' ? s.album.slice(0, Math.max(0, s.album.lastIndexOf('/'))) : '');
export const sourceName = (s) => {
  if (s.album === 'Favorites') return s.library === 'SharedLibrary' ? 'Favoris partagés' : 'Mes favoris';
  const folder = folderOf(s);
  return folder ? s.album.slice(folder.length + 1) : s.album;
};

// A day of the calendar is 100 px wide: « 6 h » and no leading emoji leave room for the title.
export const shortTime = (d) => d.getHours() + (d.getMinutes() ? ':' + String(d.getMinutes()).padStart(2, '0') : '\u00a0h');
export const bareTitle = (t) => t.replace(/^[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\s]+/u, '') || t;

// The stadium only when the whole line fits.
export const matchPlace = (day, league, venue) => {
  const all = [day, league, venue].filter(Boolean).join(' · ');
  return all.length > 40 ? day + ' · ' + league : all;
};

// Names some integrations only give in English.
const FR = { Consumption: 'Consommation' };
export const sensorName = (name, device) => {
  const short = device && name.indexOf(device) === 0 ? name.slice(device.length).trim() : name;
  return FR[short] || short || name;
};
