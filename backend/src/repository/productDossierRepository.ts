import { query, withTransaction } from "../db.js";
import { NotFoundError, ValidationError } from "../utils/errors.js";
import { isMissingColumn } from "../utils/migrationCheck.js";
import type { BomItem } from "../utils/bomParser.js";

export interface StoredBomItem extends BomItem {
  id: string;
  sourceFile: string;
  source: string;
  importedAt: string;
}

export async function replaceBom(
  productId: string,
  items: BomItem[],
  meta: { sourceFile: string; sourceHash: string; source?: "upload" | "plm" },
): Promise<number> {
  await withTransaction(async (client) => {
    await client.query("DELETE FROM product_bom_items WHERE product_id = $1", [
      productId,
    ]);
    const BATCH = 500;
    for (let i = 0; i < items.length; i += BATCH) {
      const slice = items.slice(i, i + BATCH);
      const values: unknown[] = [];
      const tuples = slice.map((it) => {
        const base = values.length;
        values.push(
          productId,
          it.lineNo,
          it.partNumber,
          it.description,
          it.manufacturer,
          it.supplier,
          it.material,
          it.quantity,
          it.unit,
          it.rohs,
          it.reach,
          JSON.stringify(it.extra),
          meta.sourceFile,
          meta.sourceHash,
          meta.source ?? "upload",
        );
        return `(${Array.from({ length: 15 }, (_, k) => `$${base + k + 1}`).join(",")})`;
      });
      await client.query(
        `INSERT INTO product_bom_items
           (product_id, line_no, part_number, description, manufacturer, supplier, material,
            quantity, unit, rohs, reach, extra, source_file, source_hash, source)
         VALUES ${tuples.join(",")}`,
        values,
      );
    }
  });
  return items.length;
}

export async function listBom(productId: string): Promise<StoredBomItem[]> {
  const res = await query<any>(
    `SELECT * FROM product_bom_items WHERE product_id = $1 ORDER BY line_no ASC`,
    [productId],
  );
  return res.rows.map((r) => ({
    id: r.id,
    lineNo: r.line_no,
    partNumber: r.part_number,
    description: r.description,
    manufacturer: r.manufacturer,
    supplier: r.supplier,
    material: r.material,
    quantity: r.quantity,
    unit: r.unit,
    rohs: r.rohs,
    reach: r.reach,
    extra: r.extra ?? {},
    sourceFile: r.source_file,
    source: r.source,
    importedAt: r.imported_at,
  }));
}

export type RenewalPathway =
  | "Renewal"
  | "Recertification"
  | "Resubmission"
  | "None";
export const RENEWAL_PATHWAYS: RenewalPathway[] = [
  "Renewal",
  "Recertification",
  "Resubmission",
  "None",
];

/**
 * Geography a certificate applies to when none is given: FDA → US, EU MDR/IVDR/MDD → EU,
 * ISO 13485 → GLOBAL (QMS). Anything else (test reports, …) → null = not a market
 * registration, so it isn't shown in certification tracking. Same rule as migration 017.
 */
export function inferCertificateCountry(certType: string): string | null {
  if (/^FDA /i.test(certType)) return "US";
  if (/^EU (MDR|IVDR|MDD)/i.test(certType)) return "EU";
  if (/ISO 13485/i.test(certType)) return "GLOBAL";
  return null;
}

export interface ProductCertificate {
  id: string;
  certType: string;
  /** US, EU, UK, … (utils/countries.ts), GLOBAL for QMS certificates, null = not tracked. */
  countryCode: string | null;
  /** Set by Regulatory Affairs; null = not set yet. */
  renewalPathway: RenewalPathway | null;
  authority: string | null;
  certNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  status: string;
  notes: string | null;
  fileName: string | null;
  fileHash: string | null;
  source: string;
  createdAt: string;
}

/**
 * DATE column → "YYYY-MM-DD". node-postgres returns DATE as a Date at local midnight, so
 * toISOString() would shift it a day back in time zones east of UTC; read the local parts.
 */
export function dateOnly(v: unknown): string | null {
  if (!v) return null;
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v).slice(0, 10);
}

function toCertificate(r: any): ProductCertificate {
  const d = dateOnly;
  return {
    id: r.id,
    certType: r.cert_type,
    countryCode: r.country_code ?? null,
    renewalPathway: r.renewal_pathway ?? null,
    authority: r.authority,
    certNumber: r.cert_number,
    issuedOn: d(r.issued_on),
    expiresOn: d(r.expires_on),
    status: r.status,
    notes: r.notes,
    fileName: r.file_name,
    fileHash: r.file_hash,
    source: r.source,
    createdAt: r.created_at,
  };
}

export async function insertCertificate(
  productId: string,
  c: {
    certType: string;
    countryCode?: string | null;
    renewalPathway?: RenewalPathway | null;
    authority?: string | null;
    certNumber?: string | null;
    issuedOn?: string | null;
    expiresOn?: string | null;
    status?: string;
    notes?: string | null;
    fileName?: string | null;
    fileHash?: string | null;
    extractedText?: string | null;
    source?: string;
  },
): Promise<ProductCertificate> {
  const countryCode =
    c.countryCode === undefined || c.countryCode === ""
      ? inferCertificateCountry(c.certType)
      : (c.countryCode?.toUpperCase() ?? null);
  const base = [
      productId,
      c.certType,
      c.authority ?? null,
      c.certNumber ?? null,
      c.issuedOn || null,
      c.expiresOn || null,
      c.status ?? "Active",
      c.notes ?? null,
      c.fileName ?? null,
      c.fileHash ?? null,
      c.extractedText ?? null,
      c.source ?? (c.fileName ? "upload" : "manual"),
  ];
  const sql = (extraCols: string, extraVals: string) =>
    `INSERT INTO product_certificates
       (product_id, cert_type, authority, cert_number, issued_on, expires_on, status, notes,
        file_name, file_hash, extracted_text, source${extraCols})
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12${extraVals})
     RETURNING *`;
  const res = await query<any>(sql(", country_code, renewal_pathway", ",$13,$14"), [
    ...base,
    countryCode,
    c.renewalPathway || null,
  ]).catch((err) => {
    // Before migration 017: save without the tracking fields, as before.
    if (isMissingColumn(err)) return query<any>(sql("", ""), base);
    throw err;
  });
  return toCertificate(res.rows[0]);
}

/** Tracking fields Regulatory Affairs can correct on an existing certificate. */
export async function updateCertificate(
  productId: string,
  certId: string,
  patch: {
    countryCode?: string | null;
    renewalPathway?: RenewalPathway | null;
    expiresOn?: string | null;
    status?: string;
    notes?: string | null;
  },
): Promise<ProductCertificate> {
  const columns: Record<string, string> = {
    countryCode: "country_code",
    renewalPathway: "renewal_pathway",
    expiresOn: "expires_on",
    status: "status",
    notes: "notes",
  };
  const sets: string[] = [];
  const values: unknown[] = [certId, productId];
  for (const [key, column] of Object.entries(columns)) {
    if (!(key in patch)) continue;
    let v = (patch as Record<string, unknown>)[key];
    if (v === "") v = null;
    if (key === "countryCode" && typeof v === "string") v = v.toUpperCase();
    values.push(v ?? null);
    sets.push(`${column} = $${values.length}`);
  }
  if (sets.length) {
    const res = await query(
      `UPDATE product_certificates SET ${sets.join(", ")} WHERE id = $1 AND product_id = $2`,
      values,
    );
    if (res.rowCount === 0)
      throw new NotFoundError(`Certificate ${certId} not found`);
  }
  const res = await query<any>(
    "SELECT * FROM product_certificates WHERE id = $1 AND product_id = $2",
    [certId, productId],
  );
  if (!res.rows.length) throw new NotFoundError(`Certificate ${certId} not found`);
  return toCertificate(res.rows[0]);
}

export async function listCertificates(
  productId: string,
): Promise<ProductCertificate[]> {
  const res = await query<any>(
    `SELECT * FROM product_certificates WHERE product_id = $1 ORDER BY expires_on NULLS LAST, created_at`,
    [productId],
  );
  return res.rows.map(toCertificate);
}

export async function deleteCertificate(
  productId: string,
  certId: string,
): Promise<void> {
  const res = await query(
    "DELETE FROM product_certificates WHERE id = $1 AND product_id = $2",
    [certId, productId],
  );
  if (res.rowCount === 0)
    throw new NotFoundError(`Certificate ${certId} not found`);
}

// ---------- Technical documentation ----------

export interface ProductDocument {
  id: string;
  docType: string;
  fileName: string;
  fileKind: string;
  sizeBytes: number;
  fileHash: string;
  textTruncated: boolean;
  chunkCount: number;
  createdAt: string;
  /** Review tracking (migration 018). Null when not set or the migration isn't applied. */
  reviewCycle: DocumentReviewCycle | null;
  lastReviewedOn: string | null;
  reviewBasis: "manual" | "assumed" | null;
  reviewNote: string | null;
}

export type DocumentReviewCycle = "Quarterly" | "Annual" | "Biennial" | "On change";

function toDocument(r: any): ProductDocument {
  return {
    id: r.id,
    docType: r.doc_type,
    fileName: r.file_name,
    fileKind: r.file_kind,
    sizeBytes: r.size_bytes,
    fileHash: r.file_hash,
    textTruncated: r.text_truncated,
    chunkCount: r.chunk_count,
    createdAt: r.created_at,
    reviewCycle: r.review_cycle ?? null,
    lastReviewedOn: dateOnly(r.last_reviewed_on ?? null),
    reviewBasis: r.review_basis ?? null,
    reviewNote: r.review_note ?? null,
  };
}

export async function insertDocumentWithChunks(
  productId: string,
  doc: {
    docType: string;
    fileName: string;
    fileKind: string;
    sizeBytes: number;
    fileHash: string;
    textTruncated: boolean;
  },
  chunks: { text: string; embedding: number[] }[],
): Promise<ProductDocument> {
  return withTransaction(async (client) => {
    const res = await client.query(
      `INSERT INTO product_documents
         (product_id, doc_type, file_name, file_kind, size_bytes, file_hash, text_truncated, chunk_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        productId,
        doc.docType,
        doc.fileName,
        doc.fileKind,
        doc.sizeBytes,
        doc.fileHash,
        doc.textTruncated,
        chunks.length,
      ],
    );
    const documentId = res.rows[0].id;
    for (let i = 0; i < chunks.length; i++) {
      await client.query(
        `INSERT INTO product_document_chunks (document_id, product_id, chunk_index, chunk_text, embedding)
         VALUES ($1,$2,$3,$4,$5)`,
        [
          documentId,
          productId,
          i,
          chunks[i].text,
          `[${chunks[i].embedding.join(",")}]`,
        ],
      );
    }
    return toDocument(res.rows[0]);
  });
}

export async function listDocuments(
  productId: string,
): Promise<ProductDocument[]> {
  const res = await query<any>(
    `SELECT * FROM product_documents WHERE product_id = $1 ORDER BY created_at DESC`,
    [productId],
  );
  return res.rows.map(toDocument);
}

/** Documents of several products (document review overview), grouped by the caller. */
export async function listDocumentsForProducts(
  productIds: string[],
): Promise<(ProductDocument & { productId: string })[]> {
  if (!productIds.length) return [];
  const res = await query<any>(
    `SELECT * FROM product_documents WHERE product_id = ANY($1::uuid[])
     ORDER BY product_id, doc_type, file_name`,
    [productIds],
  );
  return res.rows.map((r) => ({ ...toDocument(r), productId: r.product_id }));
}

/**
 * Text of the given documents, in chunk order — only chunks that cite a standard or
 * mention a review, so the review check doesn't load every chunk.
 */
export async function documentReviewText(
  documentIds: string[],
): Promise<{ documentId: string; chunkIndex: number; text: string; lastChunk: boolean }[]> {
  if (!documentIds.length) return [];
  const res = await query<any>(
    `SELECT c.document_id, c.chunk_index, c.chunk_text, d.chunk_count
       FROM product_document_chunks c JOIN product_documents d ON d.id = c.document_id
      WHERE c.document_id = ANY($1::uuid[])
        AND c.chunk_text ~* '(ISO|IEC)\\s*[0-9]|review|requalif'
      ORDER BY c.document_id, c.chunk_index`,
    [documentIds],
  );
  return res.rows.map((r) => ({
    documentId: r.document_id,
    chunkIndex: r.chunk_index,
    text: r.chunk_text,
    lastChunk: r.chunk_index >= r.chunk_count - 1,
  }));
}

/** Records a review (or changes the cycle) of one document. Needs migration 018. */
export async function updateDocumentReview(
  productId: string,
  documentId: string,
  patch: {
    reviewCycle?: DocumentReviewCycle | null;
    lastReviewedOn?: string | null;
    reviewNote?: string | null;
  },
): Promise<ProductDocument> {
  const sets: string[] = [];
  const values: unknown[] = [documentId, productId];
  const add = (col: string, v: unknown) => {
    values.push(v);
    sets.push(`${col} = $${values.length}`);
  };
  if (patch.reviewCycle !== undefined) add("review_cycle", patch.reviewCycle || null);
  if (patch.lastReviewedOn !== undefined) {
    add("last_reviewed_on", patch.lastReviewedOn || null);
    add("review_basis", patch.lastReviewedOn ? "manual" : null);
  }
  if (patch.reviewNote !== undefined) add("review_note", patch.reviewNote || null);
  if (!sets.length) throw new ValidationError("Nothing to update.");
  const res = await query<any>(
    `UPDATE product_documents SET ${sets.join(", ")}
      WHERE id = $1 AND product_id = $2 RETURNING *`,
    values,
  );
  if (!res.rows.length) throw new NotFoundError(`Document ${documentId} not found`);
  return toDocument(res.rows[0]);
}

export async function deleteDocument(
  productId: string,
  documentId: string,
): Promise<void> {
  const res = await query(
    "DELETE FROM product_documents WHERE id = $1 AND product_id = $2",
    [documentId, productId],
  );
  if (res.rowCount === 0)
    throw new NotFoundError(`Document ${documentId} not found`);
}

export interface ProductDocumentChunk {
  documentId: string;
  fileName: string;
  docType: string;
  chunkText: string;
  score: number;
}

export async function searchAllProductDocumentChunks(
  queryEmbedding: number[],
  topK = 10,
): Promise<{ productId: string; fileName: string; score: number }[]> {
  const res = await query<any>(
    `SELECT c.product_id, d.file_name, c.embedding <=> $1 AS distance
     FROM product_document_chunks c JOIN product_documents d ON d.id = c.document_id
     ORDER BY c.embedding <=> $1
     LIMIT $2`,
    [`[${queryEmbedding.join(",")}]`, topK],
  );
  return res.rows.map((r) => ({
    productId: r.product_id,
    fileName: r.file_name,
    score: 1 - Number(r.distance),
  }));
}

export async function searchProductDocumentChunks(
  productId: string,
  queryEmbedding: number[],
  topK = 6,
): Promise<ProductDocumentChunk[]> {
  const res = await query<any>(
    `SELECT c.document_id, d.file_name, d.doc_type, c.chunk_text, c.embedding <=> $2 AS distance
     FROM product_document_chunks c JOIN product_documents d ON d.id = c.document_id
     WHERE c.product_id = $1
     ORDER BY c.embedding <=> $2
     LIMIT $3`,
    [productId, `[${queryEmbedding.join(",")}]`, topK],
  );
  return res.rows.map((r) => ({
    documentId: r.document_id,
    fileName: r.file_name,
    docType: r.doc_type,
    chunkText: r.chunk_text,
    score: 1 - Number(r.distance),
  }));
}
