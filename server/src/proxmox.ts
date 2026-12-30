// Read-only view of a Proxmox cluster. PVE_TOKEN is an API token whose user only has the role PVEAuditor, for example
// « wallframe@pve!frame=... ».
import { secret } from "./settings.ts";

const CACHE_MS = 20_000;
let cache: { at: number; of: string; data: unknown } | null = null;

export const proxmoxConfigured = (c?: { hosts?: string[] }) => !!(secret("PVE_TOKEN") && c?.hosts?.length);

async function call(hosts: string[], path: string): Promise<any> {
  let lastErr: unknown;
  // Either node answers for the whole cluster; try the other one if the first is down.
  for (const host of hosts) {
    try {
      const r = await fetch(`https://${/:\d+$/.test(host) ? host : `${host}:8006`}/api2/json/${path}`, {
        headers: { Authorization: `PVEAPIToken=${secret("PVE_TOKEN")}` },
        signal: AbortSignal.timeout(6000),
        // Proxmox signs its own certificate.
        tls: { rejectUnauthorized: false },
      } as RequestInit);
      if (r.ok) return ((await r.json()) as { data: any }).data;
      if (r.status < 500) throw new Error(`PVE ${r.status}`);
      lastErr = new Error(`PVE ${r.status}`);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

export async function proxmox(hosts: string[]) {
  const of = hosts.join();
  if (cache?.of === of && Date.now() - cache.at < CACHE_MS) return cache.data;
  const res: any[] = await call(hosts, "cluster/resources");
  const pick = (r: any) => ({ id: r.id, name: r.name ?? r.node, node: r.node, status: r.status, cpu: r.cpu ?? 0, maxcpu: r.maxcpu ?? 0,
    mem: r.mem ?? 0, maxmem: r.maxmem ?? 0, uptime: r.uptime ?? 0, vmid: r.vmid, type: r.type, disk: r.disk ?? 0, maxdisk: r.maxdisk ?? 0 });
  const data = {
    nodes: res.filter((r) => r.type === "node").map(pick).sort((a, b) => a.name.localeCompare(b.name)),
    guests: res.filter((r) => r.type === "qemu" || r.type === "lxc").map(pick).sort((a, b) => a.vmid - b.vmid),
    storage: res.filter((r) => r.type === "storage" && r.maxdisk > 0 && r.status === "available").map((r) => ({ name: r.storage, node: r.node, used: r.disk, total: r.maxdisk,
      type: r.plugintype, content: r.content, shared: !!r.shared })),
  };
  cache = { at: Date.now(), of, data };
  return data;
}

const soft = (p: Promise<any>) => p.catch(() => null);
// Day RRD has one point per minute; the frame only draws ~100 px wide sparklines.
function down(values: number[], n = 96) {
  if (values.length <= n) return values;
  const step = values.length / n;
  return Array.from({ length: n }, (_, i) => {
    const part = values.slice(Math.floor(i * step), Math.floor((i + 1) * step));
    return +(part.reduce((a, b) => a + b, 0) / part.length).toFixed(4);
  });
}
const series = (rrd: any[] | null, key: string, of?: string) =>
  down((rrd ?? []).filter((p) => p[key] != null && (!of || p[of])).map((p) => (of ? p[key] / p[of] : p[key])));

export async function nodeDetail(hosts: string[], node: string) {
  const api = (path: string) => call(hosts, path);
  const [status, disks, rrd, tasks, ha, network] = await Promise.all([
    api(`nodes/${node}/status`),
    soft(api(`nodes/${node}/disks/list`)),
    soft(api(`nodes/${node}/rrddata?timeframe=day&cf=AVERAGE`)),
    soft(api(`nodes/${node}/tasks?limit=8`)),
    soft(api("cluster/ha/status/current")),
    soft(api(`nodes/${node}/network`)),
  ]);
  return {
    node,
    cpu: { model: status.cpuinfo?.model, cores: status.cpuinfo?.cores, threads: status.cpuinfo?.cpus, mhz: +status.cpuinfo?.mhz, usage: status.cpu, iowait: status.wait },
    load: status.loadavg?.map(Number),
    memory: status.memory, swap: status.swap, rootfs: status.rootfs, ksm: status.ksm?.shared ?? 0,
    uptime: status.uptime, kernel: status["current-kernel"]?.release, pve: status.pveversion?.split("/")[1], boot: status["boot-info"]?.mode,
    secureboot: !!status["boot-info"]?.secureboot,
    ip: (network ?? []).find((n: any) => n.address)?.address,
    disks: (disks ?? []).map((d: any) => ({ dev: d.devpath, model: d.model, type: d.type, size: d.size, health: d.health, wearout: d.wearout, used: d.used })),
    ha: /\(([^,)]+)/.exec((ha ?? []).find((h: any) => h.id === `lrm:${node}`)?.status ?? "")?.[1],
    quorate: !!(ha ?? []).find((h: any) => h.type === "quorum")?.quorate,
    history: { cpu: series(rrd, "cpu"), mem: series(rrd, "memused", "memtotal"), iowait: series(rrd, "iowait") },
    tasks: (tasks ?? []).map((t: any) => ({ type: t.type, id: t.id, start: t.starttime, end: t.endtime, status: t.status, user: t.user })),
  };
}

const sizeOf = (spec: string) => /size=([\d.]+[KMGT]?)/.exec(spec)?.[1];
function devices(config: any, type: string) {
  const disks: any[] = [], nets: any[] = [];
  for (const [k, v] of Object.entries(config)) {
    if (typeof v !== "string") continue;
    if (/^(rootfs|mp\d+|scsi\d+|virtio\d+|sata\d+|ide\d+|efidisk\d+|tpmstate\d+)$/.test(k) && !/media=cdrom/.test(v)) {
      disks.push({ key: k, storage: v.split(/[:,]/)[0], size: sizeOf(v), mount: /mp=([^,]+)/.exec(v)?.[1] ?? (k === "rootfs" ? "/" : undefined) });
    } else if (/^net\d+$/.test(k)) {
      const mac = type === "lxc" ? /hwaddr=([^,]+)/.exec(v)?.[1] : /=([0-9A-F:]{17})/i.exec(v)?.[1];
      nets.push({ key: k, bridge: /bridge=([^,]+)/.exec(v)?.[1], mac, ip: /ip=([^,]+)/.exec(v)?.[1], tag: /tag=(\d+)/.exec(v)?.[1], firewall: /firewall=1/.test(v) });
    }
  }
  return { disks, nets };
}

function addresses(type: string, raw: any): string[] {
  const list = type === "lxc" ? raw : raw?.result;
  return (list ?? []).filter((i: any) => i.name !== "lo")
    .flatMap((i: any) => (i["ip-addresses"] ?? []).map((a: any) => a["ip-address"]))
    .filter((a: string) => /^\d+\.\d+\.\d+\.\d+$/.test(a) && !a.startsWith("172.") && !a.startsWith("127."));
}

export async function guestDetail(hosts: string[], node: string, type: string, vmid: number) {
  const api = (path: string) => call(hosts, path);
  const base = `nodes/${node}/${type}/${vmid}`;
  const [config, status, ifaces, snaps, rrd, repl, tasks, jobs] = await Promise.all([
    api(`${base}/config`),
    api(`${base}/status/current`),
    soft(api(type === "lxc" ? `${base}/interfaces` : `${base}/agent/network-get-interfaces`)),
    soft(api(`${base}/snapshot`)),
    soft(api(`${base}/rrddata?timeframe=day&cf=AVERAGE`)),
    soft(api(`nodes/${node}/replication?guest=${vmid}`)),
    soft(api(`nodes/${node}/tasks?typefilter=vzdump&limit=30`)),
    soft(api("cluster/backup")),
  ]);
  const { disks, nets } = devices(config, type);
  // Scheduled jobs log one task for all guests (empty id); a manual backup logs the vmid.
  const job = (jobs ?? []).find((j: any) => j.enabled !== 0 && (j.all || String(j.vmid ?? "").split(",").includes(String(vmid))));
  const backup = (tasks ?? []).find((t: any) => t.id === String(vmid) || (job && t.id === "" && t.endtime));
  return {
    vmid, node, type, name: config.name ?? config.hostname, status: status.status, uptime: status.uptime, pid: status.pid,
    os: config.ostype, arch: config.arch, tags: config.tags?.split(/[;,]/).filter(Boolean) ?? [], onboot: !!config.onboot,
    cores: config.cores ?? status.cpus, cpuType: config.cpu, memory: +config.memory * 1048576, swap: config.swap != null ? +config.swap * 1048576 : undefined,
    usage: { cpu: status.cpu, mem: status.mem, maxmem: status.maxmem, disk: status.disk, maxdisk: status.maxdisk, swap: status.swap, maxswap: status.maxswap,
      netin: status.netin, netout: status.netout, diskread: status.diskread, diskwrite: status.diskwrite },
    pressure: { cpu: +status.pressurecpusome || 0, io: +status.pressureiosome || 0, mem: +status.pressurememorysome || 0 },
    ha: status.ha?.managed ? status.ha.state : null,
    features: config.features, bios: config.bios, agent: config.agent != null ? /^1/.test(String(config.agent)) : undefined,
    ips: addresses(type, ifaces), disks, nets,
    snapshots: (snaps ?? []).filter((s: any) => s.name !== "current").map((s: any) => ({ name: s.name, time: s.snaptime, description: s.description })),
    replication: (repl ?? []).map((r: any) => ({ target: r.target, schedule: r.schedule, disabled: !!r.disable, last: r.last_sync, fails: r.fail_count, error: r.error })),
    backup: { schedule: job ? `${job.dow ?? ""} ${job.schedule ?? job.starttime ?? ""}`.trim() : null, storage: job?.storage, next: job?.["next-run"],
      last: backup ? { start: backup.starttime, end: backup.endtime, status: backup.status } : null },
    history: { cpu: series(rrd, "cpu"), mem: series(rrd, "mem", "maxmem"), netin: series(rrd, "netin"), netout: series(rrd, "netout") },
  };
}
