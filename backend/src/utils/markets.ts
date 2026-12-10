import { ValidationError } from "./errors.js";

/**
 * Regulatory markets a change can be assessed for. Each one decides which live
 * sources are pulled, which guidance is searched and which authority the AI
 * reports on. Add a market here (plus its sources in the pipeline) to extend.
 */
export const MARKETS = {
  US: {
    authority: "FDA",
    region: "United States",
    framework: "US FDA (21 CFR / 510(k) / PMA)",
    guidanceJurisdiction: "FDA", // matches guidance_chunks.jurisdiction (docs/guidance/fda)
  },
  EU: {
    authority: "EU MDR",
    region: "European Union",
    framework: "EU MDR (Regulation (EU) 2017/745)",
    guidanceJurisdiction: "EU MDR", // matches guidance_chunks.jurisdiction (docs/guidance/eu)
  },
} as const;

export type Market = keyof typeof MARKETS;
export const ALL_MARKETS = Object.keys(MARKETS) as Market[];

/** Accepts "US,EU", ["US","EU"] or nothing (→ all markets). Rejects unknown codes. */
export function parseMarkets(input: unknown): Market[] {
  if (input === undefined || input === null || input === "") return [...ALL_MARKETS];
  const raw = Array.isArray(input) ? input : String(input).split(",");
  const codes = [...new Set(raw.map((m) => String(m).trim().toUpperCase()).filter(Boolean))];
  const unknown = codes.filter((c) => !(c in MARKETS));
  if (unknown.length) {
    throw new ValidationError(`Unknown market(s): ${unknown.join(", ")}. Use ${ALL_MARKETS.join(" and/or ")}.`);
  }
  if (!codes.length) throw new ValidationError("Select at least one regulatory market.");
  return ALL_MARKETS.filter((m) => codes.includes(m)); // stable order
}

/** Which market an AI-reported authority row belongs to (null if it can't be told). */
export function marketOfAuthority(a: { authority?: string; region?: string }): Market | null {
  const text = `${a.authority ?? ""} ${a.region ?? ""}`;
  if (/\bFDA\b|United States|\bUSA?\b/i.test(text)) return "US";
  if (/\bMDR\b|European|\bEU\b|notified body/i.test(text)) return "EU";
  return null;
}
