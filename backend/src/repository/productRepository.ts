import { query } from "../db.js";
import { NotFoundError } from "../utils/errors.js";
import type { Product } from "../types.js";

interface ProductRow {
  id: string;
  name: string;
  model: string | null;
  version: string | null;
  product_line: string | null;
  risk_class: string | null;
  markets: string | null;
  current_spec: string | null;
  current_classification: string | null;
  fda_product_code?: string | null;
  fda_submission_numbers?: string | null;
  udi_di?: string | null;
}

function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    model: row.model ?? "",
    version: row.version ?? "",
    productLine: row.product_line ?? "",
    riskClass: row.risk_class ?? "",
    markets: row.markets ?? "",
    currentSpec: row.current_spec,
    currentClassification: row.current_classification,
    fdaProductCode: row.fda_product_code ?? null,
    fdaSubmissionNumbers: row.fda_submission_numbers ?? null,
    udiDi: row.udi_di ?? null,
  };
}

/** doc_type given to documents indexed from the Regulatory Responses page. Keep in sync with the frontend (RegulatorQueries.tsx). */
export const REGULATORY_RESPONSE_DOC_TYPE = "Regulatory response source";

export async function listProducts(): Promise<
  (Product & { openChanges: number; indexedDocuments: number })[]
> {
  const res = await query<ProductRow & { open_changes: string; indexed_documents: string }>(
    `SELECT p.*,
            (SELECT count(*) FROM changes c
              WHERE c.product_id = p.id AND c.archived_at IS NULL AND c.status NOT IN ('Approved', 'Rejected'))::text AS open_changes,
            (SELECT count(*) FROM product_documents d
              WHERE d.product_id = p.id AND d.chunk_count > 0
                AND d.doc_type = $1)::text AS indexed_documents
     FROM products p ORDER BY p.name ASC`,
    [REGULATORY_RESPONSE_DOC_TYPE],
  );
  return res.rows.map((r) => ({
    ...toProduct(r),
    openChanges: Number(r.open_changes),
    /** Documents indexed from the Regulatory Responses page (seeded / other dossier documents don't count). */
    indexedDocuments: Number(r.indexed_documents),
  }));
}

export async function getProductById(id: string): Promise<Product> {
  const res = await query<ProductRow>("SELECT * FROM products WHERE id = $1", [
    id,
  ]);
  if (res.rows.length === 0) throw new NotFoundError(`Product ${id} not found`);
  return toProduct(res.rows[0]);
}

export async function createProduct(
  input: Omit<Product, "id">,
): Promise<Product> {
  const res = await query<ProductRow>(
    `INSERT INTO products (name, model, version, product_line, risk_class, markets, current_spec,
                           current_classification, fda_product_code, fda_submission_numbers, udi_di)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [
      input.name,
      input.model,
      input.version,
      input.productLine,
      input.riskClass,
      input.markets,
      input.currentSpec ?? null,
      input.currentClassification ?? null,
      input.fdaProductCode ?? null,
      input.fdaSubmissionNumbers ?? null,
      input.udiDi ?? null,
    ],
  );
  return toProduct(res.rows[0]);
}

const UPDATABLE: Record<string, string> = {
  name: "name",
  model: "model",
  version: "version",
  productLine: "product_line",
  riskClass: "risk_class",
  markets: "markets",
  currentSpec: "current_spec",
  currentClassification: "current_classification",
  fdaProductCode: "fda_product_code",
  fdaSubmissionNumbers: "fda_submission_numbers",
  udiDi: "udi_di",
};

export async function updateProduct(
  id: string,
  patch: Partial<Omit<Product, "id">>,
): Promise<Product> {
  const sets: string[] = [];
  const values: unknown[] = [id];
  for (const [key, column] of Object.entries(UPDATABLE)) {
    if (key in patch) {
      values.push((patch as Record<string, unknown>)[key] ?? null);
      sets.push(`${column} = $${values.length}`);
    }
  }
  if (sets.length === 0) return getProductById(id);
  const res = await query<ProductRow>(
    `UPDATE products SET ${sets.join(", ")}, updated_at = now() WHERE id = $1 RETURNING *`,
    values,
  );
  if (res.rows.length === 0) throw new NotFoundError(`Product ${id} not found`);
  return toProduct(res.rows[0]);
}
