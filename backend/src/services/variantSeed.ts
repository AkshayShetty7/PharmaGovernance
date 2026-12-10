/**
 * Loads each product's SKUs from its variant list (data/seeds/product_variants.json).
 * Runs automatically the first time a product's SKUs are needed — no button, no AI.
 * Older randomly generated demo SKUs are replaced; imported / PLM SKUs are never touched.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { query } from "../db.js";
import { getProductById } from "../repository/productRepository.js";
import { listBom } from "../repository/productDossierRepository.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import { replaceSeedSkus, skusFromVariantSeed, type VariantSeedFile } from "../repository/skuRepository.js";
import { logger } from "../utils/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_FILE = path.join(__dirname, "..", "data", "seeds", "product_variants.json");

let seedCache: VariantSeedFile | null = null;
async function seed(): Promise<VariantSeedFile> {
  if (!seedCache) seedCache = JSON.parse(await readFile(SEED_FILE, "utf8")) as VariantSeedFile;
  return seedCache;
}

/** Makes sure the product has its SKUs from the variant list. Returns how many it has afterwards. */
export async function ensureVariantSkus(productId: string): Promise<number> {
  const existing = await query<{ n: number; demo: number }>(
    "SELECT count(*)::int AS n, count(*) FILTER (WHERE source = 'demo')::int AS demo FROM product_skus WHERE product_id = $1",
    [productId],
  );
  const { n, demo } = existing.rows[0] ?? { n: 0, demo: 0 };
  if (n > 0 && demo === 0) return n;

  try {
    const product = await getProductById(productId);
    const bom = (await listBom(productId)).map((b) => b.partNumber).filter((p): p is string => !!p);
    const skus = skusFromVariantSeed(product, bom, await seed());
    if (!skus.length) return n;
    const created = await replaceSeedSkus(productId, skus);
    await logAuditEvent({ source: "variant-skus-loaded", detail: { productId, model: product.model, created, at: new Date().toISOString() } });
    return created;
  } catch (err) {
    logger.warn(`Couldn't load variant SKUs for product ${productId}: ${err instanceof Error ? err.message : String(err)}`);
    return n;
  }
}
