// Reads what was typed on the frame. Each refusal is a name that the dashboard explains.
import { UserError } from "../../icloud/src/errors.ts";
import type { Probe } from "./homelab.ts";

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i;
const PVE_TOKEN = /^[^\s@!=]+@[^\s@!=]+![^\s@!=]+=[0-9a-f-]{36}$/i;

const must = (ok: boolean, code: string) => { if (!ok) throw new UserError(code, 400); };
export const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");

export function matching(v: unknown, re: RegExp, code = "bad_value"): string { const t = text(v); must(re.test(t), code); return t; }

export function origin(v: unknown): string {
  const t = text(v);
  must(/^https?:\/\/[^\s/]+/.test(t) && URL.canParse(t), "bad_url");
  return new URL(t).origin;
}

export function hosts(v: unknown): string[] {
  const list = text(v, 1000).split(/[\s,]+/).filter(Boolean);
  must(list.length > 0 && list.length <= 16 && list.every((h) => HOST.test(h.replace(/:\d{1,5}$/, ""))), "bad_hosts");
  return list;
}

/** Never more than what an HTTP header can carry: the value is sent in one. */
export function secretText(v: string): string { const t = v.trim(); must(/^[\x21-\x7e]{1,4096}$/.test(t), "bad_secret"); return t; }
export function proxmoxToken(v: string): string { const t = secretText(v); must(PVE_TOKEN.test(t), "bad_proxmox_token"); return t; }

/** One machine or site to watch. One that was there keeps its id: how long it has been down depends on it. */
export function probes(v: unknown, before: Probe[] = []): Probe[] {
  const out: Probe[] = [];
  must(Array.isArray(v) && v.length > 0 && v.length <= 40, "no_probe");
  for (const item of v as { label?: unknown; target?: unknown }[]) {
    const label = text(item?.label, 40), target = text(item?.target), tcp = /^([^:/\s]+):(\d{1,5})$/.exec(target);
    must(!!label, "no_name");
    const site = /^https?:\/\/[^\s/]+/.test(target) && URL.canParse(target);
    must(site || (!!tcp && HOST.test(tcp[1]!) && +tcp[2]! > 0 && +tcp[2]! < 65536), "bad_target");
    const slug = label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "check";
    let id = before.find((k) => k.label === label)?.id ?? slug;
    for (let n = 2; out.some((o) => o.id === id); n++) id = `${slug}-${n}`;
    out.push({ id, label, ...(tcp ? { host: tcp[1]!, port: +tcp[2]! } : { url: target }) });
  }
  return out;
}
export const target = (p: Probe) => p.url ?? `${p.host}:${p.port}`;
