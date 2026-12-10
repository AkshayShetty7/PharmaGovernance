import { createHash } from "node:crypto";

const hash = (x: string) =>
  parseInt(createHash("sha256").update(x).digest("hex").slice(0, 8), 16);
import { db, query, withTransaction, type Queryable } from "../db.js";
import { COUNTRY_CODES } from "../utils/countries.js";

export interface SkuRow {
  id: string;
  sku_code: string;
  name: string;
  variant_group: string | null;
  attributes: Record<string, string>;
  parts: string[];
  source: string;
  countries: string[] | null;
}

export async function listSkus(productId: string): Promise<SkuRow[]> {
  const res = await query<SkuRow>(
    `SELECT s.id, s.sku_code, s.name, s.variant_group, s.attributes, s.parts, s.source,
            (SELECT array_agg(r.country_code ORDER BY r.country_code) FROM sku_registrations r WHERE r.sku_id = s.id) AS countries
       FROM product_skus s WHERE s.product_id = $1 ORDER BY s.sku_code`,
    [productId],
  );
  return res.rows;
}

export async function countSkus(
  productId: string,
  conn: Queryable = db,
): Promise<number> {
  const res = await conn.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM product_skus WHERE product_id = $1",
    [productId],
  );
  return res.rows[0]?.n ?? 0;
}

export interface SeedSku {
  code: string;
  name: string;
  group: string;
  attributes: Record<string, string>;
  parts: string[];
  countries: string[];
}

export interface VariantSeedFile {
  packs: Record<string, { label: string; countries: string[] }>;
  products: Record<
    string,
    {
      variantParts: string[];
      packs: string[];
      variants: {
        code: string;
        name: string;
        group: string;
        parts: string[];
        packs?: string[];
      }[];
    }
  >;
}

export function skusFromVariantSeed(
  product: { name: string; model: string | null },
  bomParts: string[],
  seed: VariantSeedFile,
): SeedSku[] {
  const def = product.model ? seed.products[product.model] : undefined;
  if (!def) return [];
  const variantParts = new Set(def.variantParts);
  const core = bomParts.filter((p) => !variantParts.has(p));
  const base = product.name.replace(/\s*\(Demo\)/, "");
  const out: SeedSku[] = [];
  for (const v of def.variants) {
    for (const packCode of v.packs ?? def.packs) {
      const pack = seed.packs[packCode];
      if (!pack) continue;
      out.push({
        code: `${product.model}-${v.code}-${packCode}`,
        name: `${base} — ${v.name}, ${pack.label}`,
        group: v.group,
        attributes: { variant: v.name, pack: pack.label },
        parts: [...core, ...v.parts.filter((p) => bomParts.includes(p))],
        countries: pack.countries.filter((c) => COUNTRY_CODES.includes(c)),
      });
    }
  }
  return out;
}

export async function replaceSeedSkus(
  productId: string,
  skus: SeedSku[],
): Promise<number> {
  return withTransaction(async (tx) => {
    await tx.query(
      "DELETE FROM product_skus WHERE product_id = $1 AND source IN ('demo', 'seed')",
      [productId],
    );
    if (!skus.length) return 0;
    const ins = await tx.query<{ id: string; sku_code: string }>(
      `INSERT INTO product_skus (product_id, sku_code, name, variant_group, attributes, parts, source)
       SELECT $1, u.code, u.name, u.grp, u.attrs::jsonb, string_to_array(u.parts, '|'), 'seed'
         FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS u(code, name, grp, attrs, parts)
       ON CONFLICT (product_id, sku_code) DO NOTHING
       RETURNING id, sku_code`,
      [
        productId,
        skus.map((s) => s.code),
        skus.map((s) => s.name),
        skus.map((s) => s.group),
        skus.map((s) => JSON.stringify(s.attributes)),
        skus.map((s) => s.parts.join("|")),
      ],
    );
    const idByCode = new Map(ins.rows.map((r) => [r.sku_code, r.id]));
    const regs: { sku: string; country: string; ref: string }[] = [];
    for (const s of skus) {
      const id = idByCode.get(s.code);
      if (!id) continue;
      // Fictional, clearly marked registration numbers (stable for the same SKU + country).
      for (const c of s.countries)
        regs.push({
          sku: id,
          country: c,
          ref: `${c}-DEMO-${String(100000 + (hash(s.code + c) % 900000))}`,
        });
    }
    if (regs.length) {
      await tx.query(
        `INSERT INTO sku_registrations (sku_id, country_code, registration_ref)
         SELECT u.sku::uuid, u.country, u.ref FROM unnest($1::text[], $2::text[], $3::text[]) AS u(sku, country, ref)
         ON CONFLICT DO NOTHING`,
        [
          regs.map((r) => r.sku),
          regs.map((r) => r.country),
          regs.map((r) => r.ref),
        ],
      );
    }
    return ins.rows.length;
  });
}

export async function recomputeChangeSkus(
  changeId: string,
  productId: string,
  parts: string[],
): Promise<void> {
  const clean = [...new Set(parts.map((p) => p.trim()).filter(Boolean))];
  await withTransaction(async (tx) => {
    const excluded = await tx.query<{ sku_id: string }>(
      "SELECT sku_id FROM change_skus WHERE change_id = $1 AND excluded",
      [changeId],
    );
    await tx.query(
      "DELETE FROM change_skus WHERE change_id = $1 AND match_source <> 'manual'",
      [changeId],
    );
    if (clean.length) {
      await tx.query(
        `INSERT INTO change_skus (change_id, sku_id, match_source, matched_parts, excluded)
         SELECT $1, s.id, 'part-match', ARRAY(SELECT unnest(s.parts) INTERSECT SELECT unnest($3::text[])), s.id = ANY($4::uuid[])
           FROM product_skus s WHERE s.product_id = $2 AND s.parts && $3::text[]
         ON CONFLICT (change_id, sku_id) DO NOTHING`,
        [changeId, productId, clean, excluded.rows.map((r) => r.sku_id)],
      );
    } else {
      await tx.query(
        `INSERT INTO change_skus (change_id, sku_id, match_source, excluded)
         SELECT $1, s.id, 'whole-product', s.id = ANY($3::uuid[]) FROM product_skus s WHERE s.product_id = $2
         ON CONFLICT (change_id, sku_id) DO NOTHING`,
        [changeId, productId, excluded.rows.map((r) => r.sku_id)],
      );
    }
  });
}

export async function setChangeSkuExcluded(
  changeId: string,
  skuId: string,
  excluded: boolean,
): Promise<boolean> {
  const res = await query(
    "UPDATE change_skus SET excluded = $3 WHERE change_id = $1 AND sku_id = $2",
    [changeId, skuId, excluded],
  );
  return (res.rowCount ?? 0) > 0;
}

export interface ChangeSkuRow {
  sku_id: string;
  sku_code: string;
  name: string;
  variant_group: string | null;
  match_source: string;
  matched_parts: string[];
  excluded: boolean;
  countries: string[] | null;
}

export async function listChangeSkus(
  changeId: string,
): Promise<ChangeSkuRow[]> {
  const res = await query<ChangeSkuRow>(
    `SELECT cs.sku_id, s.sku_code, s.name, s.variant_group, cs.match_source, cs.matched_parts, cs.excluded,
            (SELECT array_agg(r.country_code ORDER BY r.country_code) FROM sku_registrations r WHERE r.sku_id = s.id) AS countries
       FROM change_skus cs JOIN product_skus s ON s.id = cs.sku_id
      WHERE cs.change_id = $1
      ORDER BY cs.excluded, s.sku_code`,
    [changeId],
  );
  return res.rows;
}

export async function changeRegistrationStats(changeId: string) {
  const res = await query<{
    country_code: string;
    variant_group: string | null;
    n: number;
    refs: string[];
  }>(
    `SELECT r.country_code, s.variant_group, count(*)::int AS n, (array_agg(r.registration_ref ORDER BY r.registration_ref))[1:5] AS refs
       FROM change_skus cs
       JOIN product_skus s ON s.id = cs.sku_id
       JOIN sku_registrations r ON r.sku_id = cs.sku_id
      WHERE cs.change_id = $1 AND NOT cs.excluded
      GROUP BY r.country_code, s.variant_group`,
    [changeId],
  );
  return res.rows;
}

export async function changeSkuCounts(changeId: string, productId: string) {
  const res = await query<{
    total: number;
    affected: number;
    excluded: number;
    source: string | null;
    parts: string[] | null;
  }>(
    `SELECT (SELECT count(*)::int FROM product_skus WHERE product_id = $2) AS total,
            (SELECT count(*)::int FROM change_skus WHERE change_id = $1 AND NOT excluded) AS affected,
            (SELECT count(*)::int FROM change_skus WHERE change_id = $1 AND excluded) AS excluded,
            (SELECT min(match_source) FROM change_skus WHERE change_id = $1 AND match_source <> 'manual') AS source,
            (SELECT array_agg(DISTINCT p) FROM change_skus cs, unnest(cs.matched_parts) p WHERE cs.change_id = $1) AS parts`,
    [changeId, productId],
  );
  return res.rows[0];
}
