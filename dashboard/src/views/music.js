import * as ha from '../ha.js';
import * as C from '../config.js';
import { $, $$, esc, refresh, register, toast } from '../app.js';
import { icon } from '../icons.js';
import { tr } from '../i18n.js';

const fail = (e) => toast(e.message, { error: true, icon: 'x' });
let selected = C.PLAYERS.length ? C.PLAYERS[0].id : '';

const available = () => C.PLAYERS.filter((p) => ha.ok(p.id));
// The player worth showing: whatever is playing, else the selected one.
function activePlayer() {
  const list = available();
  return list.filter((p) => ha.val(p.id) === 'playing')[0] || list.filter((p) => p.id === selected)[0] || list[0] || null;
}
// Music Assistant players only: a native entity (an Apple TV) cannot take its media.
const speakers = C.PLAYERS.filter((p) => !p.native);
function maPlayer() {
  const target = activePlayer();
  return target && !target.native ? target : speakers[0];
}
const playlists = speakers.length ? C.PLAYLISTS : [];
const canSearch = !!(speakers.length && C.MA_ENTRY);

function artUrl(id) {
  const pic = ha.attr(id, 'entity_picture');
  return pic ? (pic.charAt(0) === '/' ? ha.HA_URL + pic : pic) : '';
}
function art(id, cls) {
  const u = artUrl(id);
  return u ? '<img class="' + cls + '" src="' + esc(u) + '" alt="">' : '<div class="' + cls + ' mu-art--none">' + icon('music', 48) + '</div>';
}

function nowPlaying(p) {
  const s = ha.state(p.id);
  return {
    playing: s.state === 'playing', paused: s.state === 'paused',
    title: s.attributes.media_title,
    artist: s.attributes.media_artist || s.attributes.media_album_name || s.attributes.app_name || '',
  };
}

// ------------------------------------------------------------ mini player (Aujourd'hui)
export function miniPlayer() {
  const p = activePlayer();
  if (!p) return '';
  const np = nowPlaying(p);
  if (!np.title) {
    const lists = playlists.slice(0, 2).map((pl) => '<button class="chip" data-playlist="' + esc(pl.name) + '">' + icon('play', 18) + esc(pl.label) + '</button>').join('');
    return '<div class="card mu-mini"><div class="label">' + icon('music', 18) + tr('Music · ', 'Musique · ') + esc(p.name) + '</div>' + (lists ? '<div class="chips">' + lists + '</div>' : '<p class="empty">' + tr('Nothing playing', 'Rien en cours') + '</p>') + '</div>';
  }
  return '<div class="card mu-mini">' + art(p.id, 'mu-art') +
    '<div class="mu-mini-txt"><div class="label">' + esc(p.name) + '</div><b>' + esc(np.title) + '</b><span>' + esc(np.artist) + '</span></div>' +
    '<button class="icon-btn" data-mp="' + p.id + '" data-act="media_play_pause">' + icon(np.playing ? 'pause' : 'play', 26) + '</button></div>';
}

export function bindPlayer(el) {
  $$('[data-mp]', el).forEach((b) => b.addEventListener('click', () => {
    ha.call('media_player', b.dataset.act, {}, { entity_id: b.dataset.mp }).catch(fail);
  }));
  $$('[data-playlist]', el).forEach((b) => b.addEventListener('click', () => playPlaylist(b.dataset.playlist)));
}

async function playPlaylist(name) {
  const pl = playlists.filter((x) => x.name === name)[0], target = maPlayer().id;
  toast(tr('Starting ‘' + esc(pl.label) + '’…', 'Lancement de « ' + esc(pl.label) + ' »…'), { icon: 'music' });
  try {
    // A script of the house can do more, such as waking the speakers first.
    if (C.PLAYLIST_SCRIPT) {
      await ha.call('script', C.PLAYLIST_SCRIPT, { playlist: pl.name, lecteur: target, volume: pl.volume == null ? undefined : pl.volume, aleatoire: pl.shuffle });
      return;
    }
    // Before the music, so that it starts neither too loud nor in the wrong order. An idle speaker may refuse both.
    const set = (service, data) => ha.call('media_player', service, data, { entity_id: target }).catch((e) => console.warn(service, e.message));
    await Promise.all([pl.volume == null ? null : set('volume_set', { volume_level: pl.volume / 100 }), set('shuffle_set', { shuffle: pl.shuffle })]);
    await ha.call('music_assistant', 'play_media', { media_id: pl.name, media_type: 'playlist', enqueue: 'replace' }, { entity_id: target });
  } catch (e) { fail(e); }
}

// ------------------------------------------------------------ artwork tint
// The HA media proxy is same-origin, so the cover can be sampled to tint the card.
const tints = {};
function tintFor(url, done) {
  if (!url || url.indexOf(ha.HA_URL) !== 0) { done(null); return; }
  if (tints[url] !== undefined) { done(tints[url]); return; }
  const img = new Image();
  img.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0, 16, 16);
      const d = x.getImageData(0, 0, 16, 16).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4;
      // Pastel: mix the average colour heavily with white so text stays readable.
      const mix = (v) => Math.round(v / n * 0.28 + 255 * 0.72);
      tints[url] = 'rgb(' + mix(r) + ',' + mix(g) + ',' + mix(b) + ')';
    } catch (e) { tints[url] = null; }
    done(tints[url]);
  };
  img.onerror = () => { tints[url] = null; done(null); };
  img.src = url;
}

// ------------------------------------------------------------ search (Music Assistant / YouTube Music)
const KINDS = [['tracks', tr('Songs', 'Titres')], ['artists', tr('Artists', 'Artistes')], ['albums', 'Albums'], ['playlists', 'Playlists']];
const RECENT_KEY = 'wallframe.music.recent';
let lastQuery = '';
let results = null;
let searchSeq = 0;
let debounce = null;

// YouTube/Google covers come as =w600-h600: ask for a thumbnail the size we draw.
const thumb = (u) => (u ? u.replace(/=w\d+-h\d+(-[a-z0-9-]+)?$/i, '=w120-h120-l90-rj') : '');

function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { return []; } }
function remember(item) {
  const list = [item].concat(recent().filter((r) => r.uri !== item.uri)).slice(0, 8);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) { /* storage disabled */ }
}

function itemHTML(item, kind) {
  const who = item.artists ? item.artists.map((a) => a.name).join(', ') : (item.who || '');
  const img = item.image ? '<img src="' + esc(thumb(item.image)) + '" alt="" onerror="this.remove()">' : '';
  return '<div class="ms-item"><button class="ms-play" data-uri="' + esc(item.uri) + '" data-type="' + esc(item.media_type) + '" data-name="' + esc(item.name) + '" data-who="' + esc(who) + '" data-img="' + esc(item.image || '') + '">' +
    '<span class="ms-art">' + img + icon(kind === 'artists' ? 'person' : 'music', 22) + '</span><span class="ms-txt"><b>' + esc(item.name) + '</b><i>' + esc(who) + '</i></span></button>' +
    '<button class="ms-add" data-uri="' + esc(item.uri) + '" data-type="' + esc(item.media_type) + '" data-name="' + esc(item.name) + '" aria-label="' + tr('Add to queue', 'Ajouter à la file') + '">' + icon('plus', 22) + '</button></div>';
}

function paintResults(el) {
  const box = $('.mu-browse', el);
  if (!box) return;
  if (results === 'loading') { box.innerHTML = '<p class="empty">' + tr('Searching for ‘' + esc(lastQuery) + '’…', 'Recherche de « ' + esc(lastQuery) + ' »…') + '</p>'; return; }
  if (results && results.error) { box.innerHTML = '<p class="empty">' + tr('Search failed: ', 'Recherche impossible : ') + esc(results.error) + '</p>'; return; }
  if (results) {
    const html = KINDS.filter(([k]) => results[k] && results[k].length).map(([k, label]) =>
      '<section class="ms-sec"><div class="label">' + label + '</div><div class="ms-grid">' + results[k].map((i) => itemHTML(i, k)).join('') + '</div></section>').join('');
    box.innerHTML = html || '<p class="empty">' + tr('No results for ‘' + esc(lastQuery) + '’.', 'Aucun résultat pour « ' + esc(lastQuery) + ' ».') + '</p>';
    return;
  }
  const lists = playlists.map((pl, i) => '<button class="mu-pl mu-pl--' + i % 4 + '" data-playlist="' + esc(pl.name) + '">' + icon('play', 26) + '<b>' + esc(pl.label) + '</b>' + (pl.volume == null ? '' : '<span>volume ' + pl.volume + tr('%', ' %') + '</span>') + '</button>').join('');
  const rec = speakers.length ? recent() : [];
  box.innerHTML = (lists ? '<section class="ms-sec"><div class="label">Playlists</div><div class="mu-lists">' + lists + '</div></section>' : '') +
    (rec.length ? '<section class="ms-sec"><div class="label">' + tr('Recently played', 'Lancés récemment') + '</div><div class="ms-grid">' +
      rec.slice(0, 4).map((r) => itemHTML({ name: r.name, uri: r.uri, media_type: r.type, image: r.img, who: r.who }, 'recent')).join('') + '</div></section>' : '');
  $$('[data-playlist]', box).forEach((b) => b.addEventListener('click', () => playPlaylist(b.dataset.playlist)));
}

async function runSearch(el, query) {
  query = query.trim();
  if (query === lastQuery && results && results !== 'loading') return;
  lastQuery = query;
  if (!query) { results = null; paintResults(el); return; }
  const seq = ++searchSeq;
  results = 'loading';
  paintResults(el);
  try {
    const r = await ha.callWithResponse('music_assistant', 'search', {
      config_entry_id: C.MA_ENTRY, name: query, media_type: ['track', 'artist', 'album', 'playlist'], limit: 6,
    });
    if (seq !== searchSeq) return;
    results = r || {};
  } catch (e) {
    if (seq !== searchSeq) return;
    results = { error: e.message };
  }
  paintResults(el);
}

function playItem(btn, enqueue) {
  const p = maPlayer();
  // Answer the tap immediately: AirPlay takes a couple of seconds to start anyway.
  toast((enqueue === 'add' ? tr('Added to queue: ', 'Ajouté à la file : ') : tr('Starting: ', 'Lancement : ')) + esc(btn.dataset.name) + ' · ' + esc(p.name), { icon: 'music' });
  if (enqueue !== 'add') remember({ uri: btn.dataset.uri, type: btn.dataset.type, name: btn.dataset.name, who: btn.dataset.who || '', img: btn.dataset.img || '' });
  ha.call('music_assistant', 'play_media', { media_id: btn.dataset.uri, media_type: btn.dataset.type, enqueue }, { entity_id: p.id }).catch(fail);
}

// ------------------------------------------------------------ view
function nowHTML(p) {
  const np = nowPlaying(p);
  const vol = ha.attr(p.id, 'volume_level');
  const tabs = available().map((x) => '<button class="chip' + (x.id === p.id ? ' is-on' : '') + '" data-sel="' + x.id + '">' +
    (ha.val(x.id) === 'playing' ? icon('music', 18) : '') + esc(x.name) + '</button>').join('');
  return '<div class="chips mu-tabs">' + tabs + '</div>' +
    '<div class="card mu-now">' + art(p.id, 'mu-art') +
    '<div class="mu-meta"><div class="label">' + (np.playing ? tr('Playing', 'En lecture') : np.paused ? tr('Paused', 'En pause') : tr('Stopped', 'À l’arrêt')) + ' · ' + esc(p.name) + '</div>' +
    '<h2 class="serif mu-title">' + esc(np.title || tr('Nothing playing', 'Rien en cours')) + '</h2><p class="mu-artist">' + esc(np.artist) + '</p>' +
    '<div class="mu-ctrl">' +
    '<button class="icon-btn" data-mp="' + p.id + '" data-act="media_previous_track">' + icon('prev', 24) + '</button>' +
    '<button class="mu-play" data-mp="' + p.id + '" data-act="media_play_pause">' + icon(np.playing ? 'pause' : 'play', 30) + '</button>' +
    '<button class="icon-btn" data-mp="' + p.id + '" data-act="media_next_track">' + icon('next', 24) + '</button>' +
    (vol != null && (vol > 0 || np.title) ? '<div class="mu-vol"><button class="icon-btn" data-vol="-0.05">' + icon('minus', 22) + '</button><b class="num">' + Math.round(vol * 100) + tr('%', ' %') + '</b><button class="icon-btn" data-vol="0.05">' + icon('plus', 22) + '</button></div>' : '') +
    '</div></div></div>';
}

function paintNow(el) {
  const box = $('.mu-head', el);
  const p = activePlayer();
  if (!box || !p) return;
  box.innerHTML = nowHTML(p);
  bindPlayer(box);
  $$('[data-sel]', box).forEach((b) => b.addEventListener('click', () => { selected = b.dataset.sel; paintNow(el); }));
  $$('[data-vol]', box).forEach((b) => b.addEventListener('click', () => {
    const v = Math.max(0, Math.min(1, (ha.attr(p.id, 'volume_level') || 0) + parseFloat(b.dataset.vol)));
    ha.call('media_player', 'volume_set', { volume_level: Math.round(v * 100) / 100 }, { entity_id: p.id }).catch(fail);
  }));
  const card = $('.mu-now', box);
  tintFor(artUrl(p.id), (c) => { if (c) card.style.background = c; });
}

function render(el) {
  if (!available().length) { el.innerHTML = '<p class="empty">' + tr('No player available.', 'Aucun lecteur disponible.') + '</p>'; return; }
  if (!$('.music', el)) {
    el.innerHTML = '<div class="music"><div class="mu-head"></div>' +
      '<form class="mu-search"' + (canSearch ? '' : ' style="display:none"') + '><span class="mu-search-ic">' + icon('search', 24) + '</span>' +
      '<input class="ms-input" type="search" placeholder="' + tr('Song, artist, album…', 'Titre, artiste, album…') + '" autocomplete="off">' +
      '<button class="ms-clear" type="button" aria-label="' + tr('Clear', 'Effacer') + '">' + icon('x', 22) + '</button></form>' +
      '<div class="mu-browse"></div></div>';
    const input = $('.ms-input', el);
    const music = $('.music', el);
    // The kiosk is fullscreen, so the keyboard covers the page instead of resizing it:
    // collapse the player while searching so results sit above the keyboard.
    const searching = (on) => music.classList.toggle('is-searching', on);
    input.addEventListener('focus', () => searching(true));
    input.addEventListener('blur', () => searching(!!input.value.trim()));
    $('.mu-search', el).addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(debounce); input.blur(); runSearch(el, input.value); });
    // Search while typing: results come back in ~1 s, so start as soon as the user pauses.
    input.addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(() => runSearch(el, input.value), 550); });
    $('.ms-clear', el).addEventListener('click', () => { input.value = ''; input.blur(); searching(false); clearTimeout(debounce); runSearch(el, ''); });
    $('.mu-browse', el).addEventListener('click', (e) => {
      const b = e.target.closest('[data-uri]');
      if (b) playItem(b, b.classList.contains('ms-add') ? 'add' : 'replace');
    });
  }
  paintNow(el);
  paintResults(el);
}

let pending = false;
ha.onChange((id) => {
  if (pending || !(id.charAt(0) === '_' || C.PLAYERS.some((p) => p.id === id))) return;
  pending = true;
  setTimeout(() => { pending = false; refresh('music'); }, 300);
});

// Player updates only repaint the header, so typing and results are never interrupted.
register('music', { show: render, update: (el) => paintNow(el) });
