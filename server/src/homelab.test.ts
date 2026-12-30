import { describe, expect, test } from "bun:test";
import { probeTracker } from "./homelab.ts";

const NAS = { id: "nas", label: "NAS du salon" };
const GRAFANA = { id: "grafana", label: "Grafana" };
const T0 = new Date("2026-11-14T11:48:00Z");
const T1 = new Date("2026-11-14T11:49:00Z");

describe("probeTracker", () => {
  test("a single failed probe is not reported, two in a row are", () => {
    const saved: Record<string, string>[] = [];
    const track = probeTracker({}, (d) => saved.push({ ...d }));
    expect(track(GRAFANA, false, T0)).toEqual({ id: "grafana", label: "Grafana", ok: true, since: undefined });
    expect(track(GRAFANA, false, T1)).toEqual({ id: "grafana", label: "Grafana", ok: false, since: T1.toISOString() });
    expect(saved).toEqual([{ grafana: T1.toISOString() }]);
  });

  test("an outage persisted before a restart keeps its start date", () => {
    const track = probeTracker({ nas: "2026-11-01T08:06:00.000Z" }, () => {});
    expect(track(NAS, false, T0)).toEqual({ id: "nas", label: "NAS du salon", ok: false, since: "2026-11-01T08:06:00.000Z" });
    expect(track(NAS, false, T1).since).toBe("2026-11-01T08:06:00.000Z");
  });

  test("recovery clears the outage and saves it", () => {
    const saved: Record<string, string>[] = [];
    const track = probeTracker({ nas: "2026-11-01T08:06:00.000Z" }, (d) => saved.push({ ...d }));
    expect(track(NAS, true, T0).ok).toBe(true);
    expect(saved).toEqual([{}]);
    track(NAS, true, T1);
    expect(saved).toHaveLength(1);
  });
});
