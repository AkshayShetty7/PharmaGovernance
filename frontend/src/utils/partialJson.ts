/**
 * Parses JSON that is still being written (streamed from the AI), e.g.
 *   {"analysisSummary": "The proposed chan
 * → { analysisSummary: "The proposed chan" }
 *
 * Strategy: close any open string / arrays / objects and try JSON.parse. If
 * that fails (dangling key, half-written number or `tru`), cut back to the
 * last safe point (a comma or an opening bracket outside a string) and retry.
 * Returns undefined if nothing usable has arrived yet.
 */

interface Scan {
  closers: string;
  inString: boolean;
  trailingBackslash: boolean;
  /** Positions we can cut back to, in order. */
  cuts: number[];
}

function scan(text: string): Scan {
  const stack: string[] = [];
  const cuts: number[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") {
      stack.push(ch === "{" ? "}" : "]");
      cuts.push(i + 1); // keep the bracket, drop what follows
    } else if (ch === "}" || ch === "]") stack.pop();
    else if (ch === ",") cuts.push(i); // drop the comma and what follows
  }
  return { closers: stack.reverse().join(""), inString, trailingBackslash: escaped, cuts };
}

function tryClose(text: string): unknown | undefined {
  const s = scan(text);
  let body = text;
  if (s.inString) body = (s.trailingBackslash ? body.slice(0, -1) : body) + '"';
  try {
    return JSON.parse(body + s.closers);
  } catch {
    return undefined;
  }
}

export function parsePartialJson(text: string): unknown | undefined {
  let t = text.trimStart();
  if (!t.startsWith("{") && !t.startsWith("[")) return undefined;
  for (let attempt = 0; attempt < 40 && t; attempt++) {
    const parsed = tryClose(t);
    if (parsed !== undefined) return parsed;
    const { cuts } = scan(t);
    const cut = cuts.filter((c) => c < t.length).pop();
    if (cut === undefined || cut <= 0) return undefined;
    t = t.slice(0, cut);
  }
  return undefined;
}
