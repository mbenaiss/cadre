import { FEATURES, SERVICES_URL } from '../config.js';
import { hub } from '../hub.js';
import { $, $$, current, esc, fmt, register, sheet } from '../app.js';
import { icon } from '../icons.js';

const TABS = [FEATURES.proxmox && ['proxmox', 'Proxmox'], SERVICES_URL && ['services', 'Services']].filter(Boolean);
let tab = TABS.length ? TABS[0][0] : '';
let data = null, error = null, timer = null;

async function load(el) {
  try { data = await hub('/proxmox'); error = null; } catch (e) { error = e.message; }
  if (current === 'servers' && tab === 'proxmox') paint(el);
}

const gib = (b) => fmt.n(b / 1073741824, 1);
function uptime(s) {
  if (!s) return '';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? d + ' j ' + h + ' h' : h ? h + ' h ' + m + ' min' : m + ' min';
}
function bar(ratio, cls) {
  const pct = Math.round(Math.min(1, ratio || 0) * 100);
  return '<div class="sv-bar ' + (pct >= 85 ? 'is-high' : pct >= 65 ? 'is-mid' : '') + (cls ? ' ' + cls : '') + '"><i style="width:' + pct + '%"></i></div>';
}

function nodeCard(n, guests) {
  const on = n.status === 'online';
  const running = guests.filter((g) => g.node === n.name && g.status === 'running').length;
  return '<button class="card sv-node' + (on ? '' : ' is-down') + '" data-node="' + esc(n.name) + '"><div class="sv-node-h"><b>' + esc(n.name) + '</b><span class="hs-v hs-v--' + (on ? 'ok">en ligne' : 'bad">hors ligne') + '</span></div>' +
    (on ? '<div class="sv-metric"><span>Processeur</span><b class="num">' + Math.round(n.cpu * 100) + ' %</b></div>' + bar(n.cpu) +
      '<div class="sv-metric"><span>Mémoire</span><b class="num">' + gib(n.mem) + ' / ' + gib(n.maxmem) + ' Go</b></div>' + bar(n.mem / n.maxmem) +
      '<p class="sv-sub">' + icon('clock', 15) + 'Allumé depuis ' + uptime(n.uptime) + ' · ' + running + ' machine' + (running > 1 ? 's' : '') + ' active' + (running > 1 ? 's' : '') + '</p>'
      : '<p class="sv-sub">Le nœud ne répond pas.</p>') + '</button>';
}

function guestCard(g) {
  const on = g.status === 'running';
  return '<button class="sv-guest' + (on ? '' : ' is-off') + '" data-guest="' + g.type + '/' + esc(g.node) + '/' + g.vmid + '"><div class="sv-g-h"><i class="sv-dot"></i><b>' + esc(g.name) + '</b><span>' + (g.type === 'qemu' ? 'VM' : 'CT') + ' ' + g.vmid + '</span></div>' +
    '<p class="sv-g-sub">' + esc(g.node) + (on ? ' · ' + uptime(g.uptime) : ' · arrêtée') + '</p>' +
    (on ? '<div class="sv-g-m"><span>CPU ' + fmt.n(g.cpu * 100, 1) + ' %</span><span>' + gib(g.mem) + ' / ' + gib(g.maxmem) + ' Go</span></div>' + bar(g.mem / g.maxmem, 'sv-bar--thin') : '') + '</button>';
}

function storageHTML(list) {
  // Shared storages appear once per node: keep one.
  const seen = {};
  const rows = list.filter((s) => { const k = s.shared ? s.name : s.name + '@' + s.node; if (seen[k]) return false; seen[k] = 1; return true; })
    .sort((a, b) => b.used / b.total - a.used / a.total);
  return '<div class="sv-storage">' + rows.map((s) => '<button class="sv-st" data-storage="' + esc(s.name + '@' + s.node) + '"><div class="sv-metric"><span>' + esc(s.name) + (s.shared ? '' : ' · ' + esc(s.node)) + '</span><b class="num">' +
    Math.round(s.used / s.total * 100) + ' %</b></div>' + bar(s.used / s.total, 'sv-bar--thin') + '</button>').join('') + '</div>';
}

function proxmoxHTML() {
  if (error) return '<p class="empty">Proxmox injoignable : ' + esc(error) + '</p>';
  if (!data) return '<p class="empty">Chargement…</p>';
  return '<div class="sv-nodes">' + data.nodes.map((n) => nodeCard(n, data.guests)).join('') + '</div>' +
    '<div class="label sv-l">' + icon('box', 16) + 'Machines</div><div class="sv-guests">' + data.guests.map(guestCard).join('') + '</div>' +
    '<div class="label sv-l">' + icon('sliders', 16) + 'Stockage</div>' + storageHTML(data.storage);
}

function paint(el) {
  const body = $('.sv-body', el);
  if (!body || tab !== 'proxmox') return;
  body.innerHTML = proxmoxHTML();
  $$('[data-node]', body).forEach((b) => b.addEventListener('click', () => openNode(b.dataset.node)));
  $$('[data-guest]', body).forEach((b) => b.addEventListener('click', () => openGuest(...b.dataset.guest.split('/'))));
  $$('[data-storage]', body).forEach((b) => b.addEventListener('click', () => openStorage(b.dataset.storage)));
}

// ------------------------------------------------------------ detail sheets
const bytes = (b) => {
  if (b == null) return '–';
  const u = ['o', 'Ko', 'Mo', 'Go', 'To']; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return fmt.n(b, b < 10 && i ? 1 : 0) + ' ' + u[i];
};
const pct = (v) => (v == null ? '–' : fmt.n(v * 100, v < 0.1 ? 1 : 0) + ' %');
const when = (t) => { if (!t) return '–'; const d = new Date(t * 1000); return fmt.day(d).slice(0, 3) + '. ' + d.getDate() + ' ' + fmt.month(d) + ' · ' + fmt.time(d); };
const ago = (t) => (t ? uptime(Date.now() / 1000 - t) : '–');
const OS = { l26: 'Linux', debian: 'Debian', ubuntu: 'Ubuntu', alpine: 'Alpine', win11: 'Windows 11', win10: 'Windows 10', other: 'Autre' };
const TASKS = { vzdump: 'Sauvegarde', startall: 'Démarrage des machines', stopall: 'Arrêt des machines', aptupdate: 'Mise à jour des paquets', qmstart: 'Démarrage VM', vzstart: 'Démarrage CT',
  qmstop: 'Arrêt VM', vzstop: 'Arrêt CT', qmshutdown: 'Extinction VM', vzshutdown: 'Extinction CT', qmigrate: 'Migration VM', vzmigrate: 'Migration CT', srvreload: 'Rechargement service',
  srvrestart: 'Redémarrage service', push_file: 'Envoi de fichier', vncproxy: 'Console', imgcopy: 'Copie disque', zfscreate: 'Création ZFS', hamigrate: 'Migration HA', hastart: 'Démarrage HA' };
const HA = { started: 'gérée, démarrée', stopped: 'gérée, arrêtée', ignored: 'ignorée', error: 'en erreur', fence: 'isolée', active: 'active', idle: 'en veille' };

const row = (k, v) => (v == null || v === '' ? '' : '<li><span>' + k + '</span><b>' + v + '</b></li>');
const block = (title, ic, rows) => (rows.replace(/\s/g, '') ? '<section class="sd-block"><div class="label">' + icon(ic, 16) + title + '</div><ul class="sd-list">' + rows + '</ul></section>' : '');
const ok = (good, text) => '<span class="hs-v hs-v--' + (good ? 'ok' : 'bad') + '">' + text + '</span>';

function spark(values, label, value, max) {
  if (!values || values.length < 2) return '';
  const top = max || Math.max(...values, 1e-9), w = 300, h = 60;
  const pts = values.map((v, i) => (i * w / (values.length - 1)).toFixed(1) + ',' + (h - Math.min(1, v / top) * (h - 4) - 2).toFixed(1));
  return '<div class="sd-spark"><div class="sv-metric"><span>' + label + ' · 24 h</span><b class="num">' + value + '</b></div>' +
    '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none"><polygon points="0,' + h + ' ' + pts.join(' ') + ' ' + w + ',' + h + '"/><polyline points="' + pts.join(' ') + '"/></svg></div>';
}
const gauge = (label, used, total, text) => '<div class="sd-gauge"><div class="sv-metric"><span>' + label + '</span><b class="num">' + text + '</b></div>' + bar(total ? used / total : 0) + '</div>';

function openSheet(head, load) {
  sheet('<div class="sd">' + head + '<div class="sd-body"><p class="empty">Chargement…</p></div></div>', {
    cls: 'sheet--server',
    onMount: (el) => load().then((html) => { const b = $('.sd-body', el); if (b) b.innerHTML = html; })
      .catch((e) => { const b = $('.sd-body', el); if (b) b.innerHTML = '<p class="empty">Détails indisponibles : ' + esc(e.message) + '</p>'; }),
  });
}

function openNode(name) {
  const n = (data.nodes || []).find((x) => x.name === name) || { name };
  openSheet('<div class="label">' + icon('box', 18) + 'Nœud Proxmox</div><h2 class="sheet-h serif">' + esc(name) + '</h2>', async () => {
    const d = await hub('/proxmox/node/' + encodeURIComponent(name));
    const guests = data.guests.filter((g) => g.node === name);
    const m = d.memory || {}, sw = d.swap || {}, fs = d.rootfs || {};
    return '<div class="sd-top">' +
      gauge('Processeur', d.cpu.usage, 1, pct(d.cpu.usage)) + gauge('Mémoire', m.used, m.total, bytes(m.used) + ' / ' + bytes(m.total)) +
      gauge('Swap', sw.used, sw.total, bytes(sw.used) + ' / ' + bytes(sw.total)) + gauge('Disque système', fs.used, fs.total, bytes(fs.used) + ' / ' + bytes(fs.total)) + '</div>' +
      '<div class="sd-sparks">' + spark(d.history.cpu, 'Processeur', pct(d.cpu.usage), 1) + spark(d.history.mem, 'Mémoire', pct(m.used / m.total), 1) + spark(d.history.iowait, 'Attente disque', pct(d.cpu.iowait)) + '</div>' +
      '<div class="sd-cols">' +
      block('Système', 'home', row('État', ok(n.status !== 'offline', n.status === 'offline' ? 'hors ligne' : 'en ligne')) + row('Adresse', d.ip) + row('Allumé depuis', uptime(d.uptime)) +
        row('Proxmox VE', d.pve) + row('Noyau', d.kernel) + row('Démarrage', (d.boot || '').toUpperCase() + (d.secureboot ? ' · Secure Boot' : '')) +
        row('Charge (1, 5, 15 min)', d.load ? d.load.map((l) => fmt.n(l, 2)).join(' · ') : null) + row('Attente disque', pct(d.cpu.iowait)) +
        row('Mémoire disponible', bytes(m.available)) + (d.ksm ? row('KSM partagé', bytes(d.ksm)) : '')) +
      block('Processeur', 'sliders', row('Modèle', esc(d.cpu.model)) + row('Cœurs / threads', d.cpu.cores + ' / ' + d.cpu.threads) + row('Fréquence', fmt.n(d.cpu.mhz / 1000, 2) + ' GHz')) +
      block('Cluster', 'sparkle', row('Quorum', ok(d.quorate, d.quorate ? 'atteint' : 'perdu')) + row('HA (LRM)', HA[d.ha] || esc(d.ha)) +
        row('Machines', guests.filter((g) => g.status === 'running').length + ' actives sur ' + guests.length)) +
      block('Disques', 'box', d.disks.map((x) => row(esc(x.model || x.dev), bytes(x.size) + ' · ' + (x.type || '').toUpperCase() + ' · ' +
        ok(x.health === 'PASSED' || x.health === 'OK', x.health === 'PASSED' || x.health === 'OK' ? 'sain' : esc(x.health || '?')) +
        (x.wearout != null && x.wearout !== 'N/A' ? ' · usure ' + (100 - x.wearout) + ' %' : ''))).join('')) +
      '</div>' +
      block('Dernières tâches', 'clock', d.tasks.map((t) => row((TASKS[t.type] || esc(t.type)) + (t.id ? ' ' + esc(t.id) : '') + ' · ' + when(t.start),
        t.end ? ok(t.status === 'OK', t.status === 'OK' ? 'OK' : esc(t.status).slice(0, 60)) : '<span class="hs-v">en cours</span>')).join(''));
  });
}

function openGuest(type, node, vmid) {
  const g = (data.guests || []).find((x) => String(x.vmid) === vmid) || { name: vmid };
  openSheet('<div class="label">' + icon('box', 18) + (type === 'qemu' ? 'Machine virtuelle ' : 'Conteneur ') + vmid + ' · ' + esc(node) + '</div><h2 class="sheet-h serif">' + esc(g.name) + '</h2>', async () => {
    const d = await hub('/proxmox/' + type + '/' + encodeURIComponent(node) + '/' + vmid);
    const u = d.usage, on = d.status === 'running';
    const net = (a) => d.history[a] && d.history[a].length ? d.history[a][d.history[a].length - 1] : 0;
    return (on ? '<div class="sd-top">' +
      gauge('Processeur', u.cpu, 1, pct(u.cpu)) + gauge('Mémoire', u.mem, u.maxmem, bytes(u.mem) + ' / ' + bytes(u.maxmem)) +
      (u.maxswap ? gauge('Swap', u.swap, u.maxswap, bytes(u.swap) + ' / ' + bytes(u.maxswap)) : '') +
      (type === 'lxc' && u.maxdisk ? gauge('Disque', u.disk, u.maxdisk, bytes(u.disk) + ' / ' + bytes(u.maxdisk)) : '') + '</div>' +
      '<div class="sd-sparks">' + spark(d.history.cpu, 'Processeur', pct(u.cpu)) + spark(d.history.mem, 'Mémoire', pct(u.mem / u.maxmem), 1) +
      spark(d.history.netin, 'Réseau entrant', bytes(net('netin')) + '/s') + spark(d.history.netout, 'Réseau sortant', bytes(net('netout')) + '/s') + '</div>' : '') +
      '<div class="sd-cols">' +
      block('Général', 'home', row('État', ok(on, on ? 'en marche' : 'arrêtée')) + (on ? row('Allumée depuis', uptime(d.uptime)) : '') +
        row('Système', OS[d.os] || esc(d.os)) + row('Architecture', esc(d.arch)) + row('Démarrage auto', d.onboot ? 'oui' : 'non') +
        row('Haute dispo.', d.ha ? HA[d.ha] || esc(d.ha) : 'non') + (d.tags.length ? row('Étiquettes', d.tags.map(esc).join(', ')) : '') +
        row('Options', esc((d.features || '').replace(/=1/g, '').replace(/,/g, ', '))) + (d.bios ? row('BIOS', d.bios === 'ovmf' ? 'UEFI (OVMF)' : 'SeaBIOS') : '') +
        (d.agent != null ? row('Agent invité', d.agent ? 'actif' : 'non') : '') + (on && d.pid ? row('PID', d.pid) : '')) +
      block('Ressources', 'sliders', row('Cœurs', d.cores + (d.cpuType ? ' · ' + esc(d.cpuType) : '')) + row('Mémoire', bytes(d.memory)) + (d.swap != null ? row('Swap', bytes(d.swap)) : '') +
        d.disks.map((x) => row((x.mount ? esc(x.mount) : esc(x.key)), esc(x.storage) + (x.size ? ' · ' + esc(x.size.replace(/G$/, ' Go').replace(/K$/, ' Ko').replace(/T$/, ' To')) : ''))).join('')) +
      block('Réseau', 'sparkle', row('Adresses', d.ips.length ? d.ips.join('<br>') : (on ? 'inconnues' : null)) +
        d.nets.map((x) => row(esc(x.key), esc(x.bridge) + (x.ip ? ' · ' + (x.ip === 'dhcp' ? 'DHCP' : esc(x.ip)) : '') + (x.tag ? ' · VLAN ' + x.tag : '') + '<br><small>' + esc(x.mac) + '</small>')).join('') +
        (on ? row('Reçu / envoyé', bytes(u.netin) + ' / ' + bytes(u.netout)) + row('Lu / écrit', bytes(u.diskread) + ' / ' + bytes(u.diskwrite)) : '')) +
      block('Protection', 'clock', row('Sauvegarde', d.backup.schedule ? (esc(d.backup.schedule) + ' vers ' + esc(d.backup.storage)) : ok(false, 'aucune planifiée')) +
        (d.backup.last ? row('Dernière', when(d.backup.last.start) + ' · ' + ok(d.backup.last.status === 'OK', d.backup.last.status === 'OK' ? 'OK' : esc(d.backup.last.status).slice(0, 50))) : '') +
        (d.backup.next ? row('Prochaine', when(d.backup.next)) : '') +
        d.replication.map((x) => row('Réplication → ' + esc(x.target), x.disabled ? ok(false, 'désactivée') + ' · ' + 'dernière il y a ' + ago(x.last)
          : (x.fails ? ok(false, x.fails + ' échec' + (x.fails > 1 ? 's' : '')) : ok(true, 'il y a ' + ago(x.last))) + ' · ' + esc(x.schedule))).join('') +
        row('Instantanés', d.snapshots.length ? d.snapshots.map((x) => esc(x.name) + ' · ' + when(x.time)).join('<br>') : 'aucun') +
        (on ? row('Pression CPU / E-S / RAM', [d.pressure.cpu, d.pressure.io, d.pressure.mem].map((p) => fmt.n(p, 1) + ' %').join(' · ')) : '')) +
      '</div>';
  });
}

function openStorage(key) {
  const [name, node] = key.split('@');
  const st = (data.storage || []).filter((s) => s.name === name);
  const s = st.find((x) => x.node === node) || st[0];
  const CONTENT = { images: 'disques de VM', rootdir: 'disques de CT', backup: 'sauvegardes', iso: 'images ISO', vztmpl: 'modèles CT', snippets: 'snippets' };
  const TYPE = { zfspool: 'ZFS', dir: 'Dossier', lvmthin: 'LVM-Thin', lvm: 'LVM', nfs: 'NFS', cifs: 'SMB/CIFS', pbs: 'Proxmox Backup Server' };
  sheet('<div class="sd"><div class="label">' + icon('sliders', 18) + 'Stockage</div><h2 class="sheet-h serif">' + esc(name) + '</h2>' +
    '<div class="sd-top">' + st.map((x) => gauge(st.length > 1 ? 'Sur ' + esc(x.node) : 'Utilisé', x.used, x.total, bytes(x.used) + ' / ' + bytes(x.total))).join('') + '</div>' +
    block('Détails', 'box', row('Type', TYPE[s.type] || esc(s.type)) + row('Partagé', s.shared ? 'oui, entre les nœuds' : 'non, local à ' + esc(s.node)) +
      row('Libre', bytes(s.total - s.used)) + row('Rempli', pct(s.used / s.total)) +
      row('Contenu', (s.content || '').split(',').map((c) => CONTENT[c] || esc(c)).join(', ')) + row('Nœuds', st.map((x) => esc(x.node)).join(', '))) + '</div>',
    { cls: 'sheet--server sheet--storage' });
}

function render(el) {
  el.innerHTML = '<div class="servers">' + (TABS.length > 1 ? '<div class="sv-head"><div class="st-seg sv-tabs">' +
    TABS.map(([id, label]) => '<button class="' + (tab === id ? 'is-on' : '') + '" data-svtab="' + id + '">' + label + '</button>').join('') + '</div></div>' : '') +
    '<div class="sv-body' + (tab === 'services' ? ' sv-body--services' : '') + '">' +
    (tab === 'services' ? '<iframe class="sv-services" src="' + esc(SERVICES_URL) + '" title="Services"></iframe>' : '') + '</div></div>';
  paint(el);
  $$('[data-svtab]', el).forEach((b) => b.addEventListener('click', () => { tab = b.dataset.svtab; render(el); }));
  clearInterval(timer);
  if (tab === 'proxmox') { load(el); timer = setInterval(() => load(el), 20000); }
}

// Stop polling and unload the services page when leaving the tab.
register('servers', { show: render, hide: () => { clearInterval(timer); const f = document.querySelector('.sv-services'); if (f) f.src = 'about:blank'; } });
