import '@fontsource-variable/archivo/wdth.css';
import '@fontsource/instrument-serif/400.css';
import '../css/base.css';
import '../css/views.css';
import * as ha from './ha.js';
import { $, $$, fitStage, on, start, mode, toast } from './app.js';
import { ASSISTANT, applyConfig, configText, emptyTabs } from './config.js';
import { hub, onRefused } from './hub.js';
import { LANG, keepLanguage, tr } from './i18n.js';
import { closeLayer, pair, showWaiting } from './pairing.js';
import { chooseHome, signInResult } from './setup.js';
import { kiosk, onSettings, resolvedTheme, settings } from './settings.js';
import { BUNDLE, bundleOf } from './version.js';

const CONFIG = 'wallframe.config';
const CHECK_MS = 2 * 60 * 1000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reload = () => location.replace(location.pathname + '?t=' + Date.now());

function connection() {
  const ok = ha.isConnected();
  $('#railDot').classList.toggle('is-off', !ok);
  $('#offline').classList.toggle('is-on', !ok);
}

// Theme and backlight follow the settings; night and night-time slideshow override the backlight.
function applyDisplay() {
  const night = mode === 'night' || (mode === 'ambient' && $('#ambient').classList.contains('is-night'));
  $('#stage').dataset.theme = resolvedTheme();
  $('#stage').dataset.night = settings.nightMode;
  let level = settings.brightness === 'auto' ? -1 : settings.brightness / 100;
  if (night) level = settings.nightMode === 'off' ? 0.01 : 0.06;
  kiosk.call('setBrightness', level);
}

// ------------------------------------------------------------ config
function savedConfig() {
  try { return JSON.parse(localStorage.getItem(CONFIG)); } catch (e) { return null; }
}
function saveConfig(config) {
  try { localStorage.setItem(CONFIG, JSON.stringify(config)); } catch (e) { /* storage disabled: asked again at the next start */ }
}

/** The config of the server, or the last known one while it is down. `paired` is false when the server refused the token. */
async function loadConfig() {
  const saved = savedConfig();
  // Such a frame reaches Home Assistant without the server: its alerts must not wait for a code.
  const standalone = saved && ha.DIRECT;
  for (;;) {
    if (!ha.hubToken()) {
      if (standalone) return { config: saved, paired: false };
      await pair();
    }
    if (!saved) showWaiting(tr('Connecting to the server of the frame…', 'Connexion au serveur du cadre…'));
    try {
      // The first answer waits for Home Assistant to be read.
      const config = await hub('/config', undefined, { ms: saved ? 6000 : 20000 });
      // Without a house there is nothing to show while the server is down.
      if (!config.setup) saveConfig(config);
      return { config, paired: true };
    } catch (e) {
      if (e.status === 401) {
        if (standalone) return { config: saved, paired: false };
        await pair();
      } else if (saved) return { config: saved, paired: true };
      else {
        showWaiting(tr('The server does not answer. Trying again in a few seconds…', 'Le serveur ne répond pas. Nouvel essai dans quelques secondes…'));
        await wait(10000);
      }
    }
  }
}

// ------------------------------------------------------------ updates
// Pick up a new deploy without touching the frame: compare the bundle named by the published page.
async function newBundle() {
  const next = bundleOf(await (await fetch(ha.API_URL + '/app/index.html', { cache: 'no-store' })).text());
  return next && next !== BUNDLE;
}
function watchUpdates(config) {
  const running = configText(config);
  setInterval(async () => {
    // Someone is typing: a new page would lose the text.
    if ($('.sheet-layer.is-open')) return;
    // Two separate checks: a frame whose token is refused must still receive a new version.
    const next = await hub('/config').catch(() => null);
    if (next && configText(next) !== running) { saveConfig(next); reload(); return; }
    if (import.meta.env.PROD && await newBundle().catch(() => false)) reload();
  }, CHECK_MS);
}

// index.html is written in French, and read before the language is known.
function translatePage() {
  document.documentElement.lang = LANG;
  const names = { today: tr('Today', 'Aujourd’hui'), agenda: tr('Calendar', 'Agenda'), maison: tr('Home', 'Maison'), music: tr('Music', 'Musique'), photos: 'Photos', servers: tr('Servers', 'Serveurs'), settings: tr('Settings', 'Réglages') };
  $$('#rail [data-go]').forEach((b) => { const name = names[b.dataset.go]; if (name) $('span', b).textContent = name; });
  $('#offline').textContent = tr('Home Assistant is unreachable · reconnecting…', 'Home Assistant injoignable · reconnexion…');
}

async function boot() {
  translatePage();
  fitStage();
  applyDisplay();
  const signedIn = signInResult(), { config, paired } = await loadConfig();
  if (keepLanguage(config.language)) { reload(); return; }
  if (config.setup) { await chooseHome({ error: signedIn === 'done' ? '' : signedIn }); reload(); return; }
  applyConfig(config);
  emptyTabs().forEach((name) => $('[data-go="' + name + '"]').remove());
  const assistant = $('[data-go="agent"] span');
  if (assistant) assistant.textContent = ASSISTANT.name;
  // These modules read the config while they load.
  const { bindAmbient, keepUnlocked } = await import('./views/all.js');

  ha.onChange((id) => { if (id === '__connection') connection(); });
  on('mode', applyDisplay);
  on('minute', applyDisplay);
  on('minute', keepUnlocked);
  onSettings(applyDisplay);
  const askAgain = () => pair().then(reload);
  onRefused(askAgain);
  // Only the server knows whether this token or its own link to Home Assistant is at fault.
  ha.onRefused(() => { if (!ha.DIRECT) hub('/config').catch(() => {}); });

  $('#stage').classList.remove('is-boot');
  closeLayer();
  applyDisplay();
  start();
  bindAmbient();
  connection();
  ha.connect();
  keepUnlocked();
  window.WallframeReady = true;
  watchUpdates(config);
  if (signedIn === 'done') toast(tr('Home Assistant is connected', 'Home Assistant est connecté'), { icon: 'home' });
  if (!paired) askAgain();
}

function run() {
  // A blip while a script loads: the same page works a moment later.
  boot().catch((e) => { console.error('boot', e); setTimeout(reload, 15000); });
}
// The loader adds this script once the page is already complete.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
