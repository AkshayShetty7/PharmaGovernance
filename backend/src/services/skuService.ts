import { getProductById } from "../repository/productRepository.js";
import { listSkus } from "../repository/skuRepository.js";
import { ensureVariantSkus } from "./variantSeed.js";
import { COUNTRIES } from "../utils/countries.js";

export async function getProductSkus(productId: string) {
  await getProductById(productId); // 404 for unknown products
  await ensureVariantSkus(productId);
  const rows = await listSkus(productId);
  const perCountry: Record<string, number> = {};
  const groups: Record<string, number> = {};
  for (const r of rows) {
    for (const c of r.countries ?? []) perCountry[c] = (perCountry[c] ?? 0) + 1;
    const g = r.variant_group ?? "Other";
    groups[g] = (groups[g] ?? 0) + 1;
  }
  return {
    total: rows.length,
    fromVariantList: rows.some((r) => r.source === "seed"),
    registrations: Object.values(perCountry).reduce((a, b) => a + b, 0),
    perCountry: COUNTRIES.map((c) => ({ code: c.code, name: c.name, count: perCountry[c.code] ?? 0 })),
    groups,
    skus: rows.map((r) => ({
      id: r.id,
      skuCode: r.sku_code,
      name: r.name,
      group: r.variant_group,
      attributes: r.attributes,
      parts: r.parts,
      source: r.source,
      countries: r.countries ?? [],
    })),
  };
}
