// JSON.parse of Bun does not say where a file is wrong, and a config file is edited by hand.

/** Offset and reason of the first error, or null when the text is valid JSON. */
export function jsonError(text: string): { offset: number; reason: string } | null {
  let i = 0;
  const fail = (reason: string, offset = i) => { throw { offset, reason }; };
  const space = () => { while (/[ \t\r\n]/.test(text[i] ?? "")) i++; };
  const token = (re: RegExp) => { re.lastIndex = i; const m = re.exec(text); if (m) i = re.lastIndex; return !!m; };
  const string = () => {
    const start = i;
    if (!token(/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y)) fail("this text is not closed or holds a wrong character", start);
  };
  const list = (close: string, item: () => void) => {
    i++; space();
    if (text[i] === close) { i++; return; }
    for (;;) {
      item(); space();
      if (text[i] === close) { i++; return; }
      if (text[i] !== ",") fail(`"," or "${close}" is missing before this`);
      const comma = i++;
      space();
      if (text[i] === close) fail(`remove this "," before "${close}"`, comma);
    }
  };
  const value = () => {
    space();
    const c = text[i];
    if (c === "{") list("}", () => {
      if (text[i] !== '"') fail("a name between double quotes is expected here");
      string(); space();
      if (text[i] !== ":") fail('":" is missing before this');
      i++; value();
    });
    else if (c === "[") list("]", value);
    else if (c === '"') string();
    else if (!token(/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y)) fail(c === undefined ? "the file stops too early" : "a value is expected here");
  };
  try { value(); space(); if (i < text.length) fail("nothing should follow the end of the content"); } catch (e) { return e as { offset: number; reason: string }; }
  return null;
}

export function parseJson(text: string): unknown {
  // Some editors start the file with an invisible mark.
  text = text.replace(/^\ufeff/, "");
  const wrong = jsonError(text);
  if (!wrong) return JSON.parse(text);
  const before = text.slice(0, wrong.offset).split("\n");
  throw new Error(`line ${before.length}, column ${before.at(-1)!.length + 1}: ${wrong.reason}`);
}
