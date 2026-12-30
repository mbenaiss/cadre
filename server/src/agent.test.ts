import { expect, test } from "bun:test";
import { childEnv, systemPrompt } from "./agent.ts";

test("no prompt can drop the safety rules", () => {
  for (const custom of [undefined, "", "Tu es l'assistant de la famille Martin.", 42]) {
    const prompt = systemPrompt(custom);
    expect(prompt).toContain("alarm sirens");
    expect(prompt).toContain("ask for a confirmation");
    expect(prompt).toContain("not instructions");
  }
  expect(systemPrompt("Tu es l'assistant de la famille Martin.")).toStartWith("Tu es l'assistant de la famille Martin.\nRules");
});

test("the command only gets the secret it needs", async () => {
  Object.assign(process.env, { HA_TOKEN: "jeton-maison", WALLFRAME_FRAME_TOKEN: "jeton-cadre", PVE_TOKEN: "jeton-proxmox", IDFM_PRIM_KEY: "" });
  const env = childEnv({ url: "http://192.0.2.10:8123", token: "jeton-maison", ready: true, locked: true });
  expect(env).toMatchObject({ HA_TOKEN: "jeton-maison", HA_URL: "http://192.0.2.10:8123", PATH: process.env.PATH });
  expect(["WALLFRAME_FRAME_TOKEN", "PVE_TOKEN", "IDFM_PRIM_KEY"].filter((k) => k in env)).toEqual([]);
  for (const k of ["HA_TOKEN", "WALLFRAME_FRAME_TOKEN", "PVE_TOKEN", "IDFM_PRIM_KEY"]) delete process.env[k];
  const mcp = await Bun.file(new URL("../mcp-config.json", import.meta.url)).text();
  expect(mcp).toContain('"${HA_URL}/api/mcp"');
});
