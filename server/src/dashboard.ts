// Static files of the dashboard. They hold no secret, and script and font requests cannot carry a token: with the
// pictures of Home Assistant, this is the only part of the server that answers without one.
import { readdirSync } from "node:fs";
import { join } from "node:path";

interface Asset { path: string; type: string; body: Uint8Array<ArrayBuffer>; gzip: Uint8Array<ArrayBuffer> | null }

const HOST = /^(?:[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?|\[[0-9a-f:.]{2,45}\])(?::\d{1,5})?$/i;

/** A page of Home Assistant can load index.html into itself: its links have to name this server. */
export function absoluteLinks(html: string, host: string | null, https = false): string {
  return host && HOST.test(host) ? html.replace(/(["'])\.\/assets\//g, `$1http${https ? "s" : ""}://${host}/app/assets/`) : html;
}

/** Every file is known at start: a name that is not in the list does not exist, whatever it contains. */
export async function dashboard(dir: string) {
  const files = new Map<string, Asset>();
  for (const name of ["index.html", ...readdirSync(join(dir, "assets")).map((f) => `assets/${f}`)]) {
    const file = Bun.file(join(dir, name)), body = new Uint8Array(await file.arrayBuffer());
    // Fonts are already compressed.
    files.set(`/app/${name}`, { path: name, type: file.type, body, gzip: /\.(js|css)$/.test(name) ? Bun.gzipSync(body) : null });
  }
  return (method: string, pathname: string, accept: string | null, host: string | null = null, https = false): Response | null => {
    const f = method === "GET" ? files.get(pathname) : undefined;
    if (!f) return null;
    const page = f.path === "index.html";
    const zip = f.gzip && /\bgzip\b/.test(accept ?? "") ? f.gzip : null;
    return new Response(zip ?? (page ? absoluteLinks(new TextDecoder().decode(f.body), host, https) : f.body), {
      headers: {
        "Content-Type": f.type, "X-Content-Type-Options": "nosniff", Vary: "Accept-Encoding",
        // The names of the assets hold their hash; index.html names the current ones.
        "Cache-Control": page ? "no-store" : "public, max-age=31536000, immutable",
        ...(zip ? { "Content-Encoding": "gzip" } : {}),
      },
    });
  };
}
