import { chmodSync, existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tr } from "./lang.ts";

/**
 * The .env of the installation, read and changed line by line so that its comments and its order stay as the user left
 * them. Docker Compose reads it: a value is written so that Compose finds it unchanged.
 */

const LINE = (key: string) => new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=(.*)$`);
const COMMENTED = (key: string) => new RegExp(`^\\s*#\\s*${key}\\s*=.*$`);

function unquote(raw: string): string {
  const v = raw.trim();
  const quoted = /^(["'])(.*?)\1(?:\s+#.*)?$/.exec(v);
  return quoted ? quoted[2]! : v.replace(/(^|\s+)#.*$/, "");
}

/** Every KEY=value of the text; the last one wins, as for Compose. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (m) out[m[1]!] = unquote(m[2]!);
  }
  return out;
}

/** Why a value cannot be written, or undefined. Compose expands `$` and reads quotes and backslashes in its own way. */
export function unsupportedValue(value: string): string | undefined {
  if (/[\r\n]/.test(value)) return tr("a single line only", "une seule ligne");
  if (/["'\\$`]/.test(value)) return tr("no quote, backslash, $ or backtick", "ni guillemet, ni barre oblique inverse, ni $, ni accent grave");
  return undefined;
}

const render = (key: string, value: string) => (/[\s#]/.test(value) ? `${key}="${value}"` : `${key}=${value}`);

/**
 * The text with each key set: its last line replaced, else a commented `# KEY=` line taken over, else added at the end.
 * An empty value writes `KEY=`, which means not set.
 */
export function setEnv(text: string, values: Record<string, string>): string {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  for (const [key, value] of Object.entries(values)) {
    const bad = unsupportedValue(value);
    if (bad) throw new Error(`${key}: ${bad}`);
    let at = lines.findLastIndex((l) => LINE(key).test(l));
    if (at < 0) at = lines.findIndex((l) => COMMENTED(key).test(l));
    if (at >= 0) lines[at] = render(key, value);
    else lines.push(render(key, value));
  }
  return `${lines.join("\n")}\n`;
}

/** Writes through a temporary file: a reader never sees half a file. */
export function writeWhole(path: string, text: string, mode: number): void {
  const target = existsSync(path) ? realpathSync(path) : path;
  const tmp = join(dirname(target), `.cadre.${process.pid}.tmp`);
  writeFileSync(tmp, text, { mode });
  chmodSync(tmp, mode);
  renameSync(tmp, target);
}

export class EnvFile {
  constructor(readonly path: string) {}

  read(): Record<string, string> {
    return existsSync(this.path) ? parseEnv(readFileSync(this.path, "utf8")) : {};
  }

  set(values: Record<string, string>): void {
    const before = existsSync(this.path) ? readFileSync(this.path, "utf8") : "";
    writeWhole(this.path, setEnv(before, values), 0o600);
  }
}
