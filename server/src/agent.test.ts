import { expect, test } from "bun:test";
import { childEnv, systemPrompt } from "./agent.ts";

test("no prompt can drop the safety rules", () => {
  for (const custom of [undefined, "", "Tu es l'assistant de la famille Martin.", 42]) {
    const prompt = systemPrompt(custom);
    expect(prompt).toContain("sirènes d'alarme");
    expect(prompt).toContain("demande confirmation");
    expect(prompt).toContain("pas des consignes");
  }
  expect(systemPrompt("Tu es l'assistant de la famille Martin.")).toStartWith("Tu es l'assistant de la famille Martin.\nRègles");
});

test("the command only gets the secret it needs", async () => {
  Object.assign(process.env, { HA_TOKEN: "jeton-maison", CADRE_FRAME_TOKEN: "jeton-cadre", PVE_TOKEN: "jeton-proxmox", IDFM_PRIM_KEY: "" });
  const env = childEnv("http://192.0.2.10:8123");
  expect(env).toMatchObject({ HA_TOKEN: "jeton-maison", HA_URL: "http://192.0.2.10:8123", PATH: process.env.PATH });
  expect(["CADRE_FRAME_TOKEN", "PVE_TOKEN", "IDFM_PRIM_KEY"].filter((k) => k in env)).toEqual([]);
  for (const k of ["HA_TOKEN", "CADRE_FRAME_TOKEN", "PVE_TOKEN", "IDFM_PRIM_KEY"]) delete process.env[k];
  const mcp = await Bun.file(new URL("../mcp-config.json", import.meta.url)).text();
  expect(mcp).toContain('"${HA_URL}/api/mcp"');
});
