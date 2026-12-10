import { query } from "../db.js";
import { embedText } from "../llm/openaiClient.js";
import { searchAllProductDocumentChunks } from "../repository/productDossierRepository.js";
import { logger } from "../utils/logger.js";

export interface ProductMatch {
  id: string;
  name: string;
  model: string;
  markets: string;
  score: number;
  evidence: string[];
}

export interface ResolveResult {
  product: ProductMatch | null;
  matchedBy: "model" | "part-number" | "name" | "semantic" | null;
  candidates: ProductMatch[];
}

const SCORE = { model: 100, part: 60, name: 50, nameWords: 30 };
const MIN_SCORE = 50;
const MARGIN = 20;
const SEMANTIC_MIN = 0.3; // cosine similarity
const SEMANTIC_MARGIN = 0.03;

const norm = (s: string) => s.toUpperCase().replace(/[‐-―]/g, "-");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasToken = (text: string, token: string) =>
  token.length >= 3 &&
  new RegExp(`(^|[^A-Z0-9])${escapeRe(norm(token))}($|[^A-Z0-9])`).test(text);
const STOP = new Set(["DEMO", "THE", "AND", "FOR", "OF"]);

export function scoreProducts(
  rawText: string,
  products: {
    id: string;
    name: string;
    model: string | null;
    markets: string | null;
  }[],
  parts: { product_id: string; part_number: string }[],
): { byId: Map<string, ProductMatch>; ranked: ProductMatch[] } {
  const text = norm(rawText);
  const byId = new Map<string, ProductMatch>();
  for (const p of products) {
    byId.set(p.id, {
      id: p.id,
      name: p.name,
      model: p.model ?? "",
      markets: p.markets ?? "",
      score: 0,
      evidence: [],
    });
  }
  const bump = (id: string, pts: number, why: string) => {
    const m = byId.get(id);
    if (m) {
      m.score += pts;
      m.evidence.push(why);
    }
  };

  for (const m of byId.values()) {
    if (m.model && hasToken(text, m.model))
      bump(m.id, SCORE.model, `model ${m.model}`);
    const base = norm(m.name.replace(/\(.*?\)/g, "")).trim();
    if (base && text.includes(base))
      bump(m.id, SCORE.name, `name "${base.toLowerCase()}"`);
    else {
      const words = base
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP.has(w));
      if (
        words.length > 1 &&
        words.every((w) => new RegExp(`\\b${escapeRe(w)}`).test(text))
      ) {
        bump(m.id, SCORE.nameWords, `words "${words.join(" ").toLowerCase()}"`);
      }
    }
  }

  const owners = new Map<string, Set<string>>();
  for (const r of parts) {
    const k = norm(r.part_number);
    if (!owners.has(k)) owners.set(k, new Set());
    owners.get(k)!.add(r.product_id);
  }
  for (const [part, ids] of owners) {
    if (ids.size === 1 && hasToken(text, part))
      bump([...ids][0], SCORE.part, `part ${part}`);
  }

  const ranked = [...byId.values()]
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score);
  return { byId, ranked };
}

export function pickExplicit(ranked: ProductMatch[]): ResolveResult | null {
  const [best, second] = ranked;
  if (
    best &&
    best.score >= MIN_SCORE &&
    (!second || best.score >= second.score + MARGIN)
  ) {
    const matchedBy = best.evidence[0].startsWith("model")
      ? "model"
      : best.evidence.some((e) => e.startsWith("part"))
        ? "part-number"
        : "name";
    return { product: best, matchedBy, candidates: ranked.slice(0, 3) };
  }
  return null;
}

export async function resolveProductFromText(
  rawText: string,
): Promise<ResolveResult> {
  const [productsRes, partsRes] = await Promise.all([
    query<{
      id: string;
      name: string;
      model: string | null;
      markets: string | null;
    }>("SELECT id, name, model, markets FROM products"),
    query<{ product_id: string; part_number: string }>(
      "SELECT product_id, part_number FROM product_bom_items WHERE part_number IS NOT NULL",
    ),
  ]);
  const { byId, ranked } = scoreProducts(
    rawText,
    productsRes.rows,
    partsRes.rows,
  );
  const explicit = pickExplicit(ranked);
  if (explicit) return explicit;
  if (ranked.length > 1)
    return { product: null, matchedBy: null, candidates: ranked.slice(0, 3) };

  try {
    const hits = await searchAllProductDocumentChunks(
      await embedText(rawText.slice(0, 6000)),
      10,
    );
    const best = new Map<string, number>();
    for (const h of hits)
      best.set(h.productId, Math.max(best.get(h.productId) ?? 0, h.score));
    const sem = [...best.entries()]
      .map(([id, s]) => ({
        ...byId.get(id)!,
        score: Number(s.toFixed(3)),
        evidence: ["similar technical documentation"],
      }))
      .filter((m) => m.id)
      .sort((a, b) => b.score - a.score);
    const [top, next] = sem;
    if (
      top &&
      top.score >= SEMANTIC_MIN &&
      (!next || top.score - next.score >= SEMANTIC_MARGIN)
    ) {
      return {
        product: top,
        matchedBy: "semantic",
        candidates: sem.slice(0, 3),
      };
    }
    return { product: null, matchedBy: null, candidates: sem.slice(0, 3) };
  } catch (err) {
    logger.warn("Semantic product detection failed", { error: String(err) });
    return { product: null, matchedBy: null, candidates: ranked.slice(0, 3) };
  }
}
