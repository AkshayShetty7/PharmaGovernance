import { query } from "../db.js";
import { NotFoundError, ValidationError } from "../utils/errors.js";
import { isMissingColumn, rethrowIfMigrationMissing } from "../utils/migrationCheck.js";

export type ValidationStatus = "Draft" | "Saved";
export type OverallStatus = "Compliant" | "Gaps found" | "Needs review";
/** 'renewal-reassessment' = a normal validation run started for a certificate's renewal. */
export type ValidationPurpose = "validation" | "renewal-reassessment";

export interface ComplianceValidation {
  id: string;
  productId: string;
  productName: string;
  policy: "US-FDA" | "EU-MDR";
  deviceClass: string | null;
  status: ValidationStatus;
  overallStatus: OverallStatus;
  characteristics: Record<string, boolean>;
  checklist: unknown[];
  findings: unknown[];
  standards: unknown[];
  sources: unknown[];
  liveData: Record<string, unknown>;
  summary: Record<string, unknown>;
  savedBy: string | null;
  savedAt: string | null;
  notes: string | null;
  createdAt: string;
  /** Certificate the run was started for (renewal reassessment), else null. */
  certificateId: string | null;
  purpose: ValidationPurpose;
}

export type ComplianceValidationSummary = Pick<
  ComplianceValidation,
  | "id"
  | "productId"
  | "productName"
  | "policy"
  | "deviceClass"
  | "status"
  | "overallStatus"
  | "summary"
  | "savedBy"
  | "savedAt"
  | "createdAt"
  | "certificateId"
  | "purpose"
>;

function toValidation(r: any): ComplianceValidation {
  return {
    id: r.id,
    productId: r.product_id,
    productName: r.product_name,
    policy: r.policy ?? "US-FDA",
    deviceClass: r.device_class ?? null,
    status: r.status,
    overallStatus: r.overall_status,
    characteristics: r.characteristics ?? {},
    checklist: r.checklist ?? [],
    findings: r.findings ?? [],
    standards: r.standards ?? [],
    sources: r.sources ?? [],
    liveData: r.live_data ?? {},
    summary: r.summary ?? {},
    savedBy: r.saved_by,
    savedAt: r.saved_at,
    notes: r.notes,
    createdAt: r.created_at,
    certificateId: r.certificate_id ?? null,
    purpose: r.purpose ?? "validation",
  };
}

function toSummary(v: ComplianceValidation): ComplianceValidationSummary {
  return {
    id: v.id,
    productId: v.productId,
    productName: v.productName,
    policy: v.policy,
    deviceClass: v.deviceClass,
    status: v.status,
    overallStatus: v.overallStatus,
    summary: v.summary,
    savedBy: v.savedBy,
    savedAt: v.savedAt,
    createdAt: v.createdAt,
    certificateId: v.certificateId,
    purpose: v.purpose,
  };
}

const SELECT = `SELECT v.*, p.name AS product_name
                FROM compliance_validations v JOIN products p ON p.id = v.product_id`;

export async function insertValidation(input: {
  productId: string;
  policy: "US-FDA" | "EU-MDR";
  deviceClass: string;
  overallStatus: OverallStatus;
  characteristics: Record<string, boolean>;
  checklist: unknown[];
  findings: unknown[];
  standards: unknown[];
  sources: unknown[];
  liveData: Record<string, unknown>;
  summary: Record<string, unknown>;
  certificateId?: string | null;
  purpose?: ValidationPurpose;
}): Promise<ComplianceValidation> {
  // Runs that aren't linked to a certificate use the original column list, so plain
  // Compliance Validation keeps working the same way.
  const linked = Boolean(input.certificateId) || input.purpose === "renewal-reassessment";
  const res = await query<{ id: string }>(
    `INSERT INTO compliance_validations
       (product_id, status, overall_status, characteristics, checklist, findings, standards, sources, live_data, summary,
        policy, device_class${linked ? ", certificate_id, purpose" : ""})
     VALUES ($1, 'Draft', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11${linked ? ", $12, $13" : ""})
     RETURNING id`,
    [
      input.productId,
      input.overallStatus,
      JSON.stringify(input.characteristics),
      JSON.stringify(input.checklist),
      JSON.stringify(input.findings),
      JSON.stringify(input.standards),
      JSON.stringify(input.sources),
      JSON.stringify(input.liveData),
      JSON.stringify(input.summary),
      input.policy,
      input.deviceClass,
      ...(linked
        ? [input.certificateId ?? null, input.purpose ?? "renewal-reassessment"]
        : []),
    ],
  ).catch(rethrowIfMigrationMissing);
  return getValidation(res.rows[0].id);
}

export async function getValidation(id: string): Promise<ComplianceValidation> {
  const res = await query<any>(`${SELECT} WHERE v.id = $1`, [id]);
  if (!res.rows.length) throw new NotFoundError(`Validation ${id} not found`);
  return toValidation(res.rows[0]);
}

/** History. `productId` narrows to one product; `savedOnly` hides drafts. */
export async function listValidations(
  opts: { productId?: string; savedOnly?: boolean; limit?: number } = {},
): Promise<ComplianceValidationSummary[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.productId) {
    params.push(opts.productId);
    where.push(`v.product_id = $${params.length}`);
  }
  if (opts.savedOnly) where.push(`v.status = 'Saved'`);
  params.push(Math.min(opts.limit ?? 100, 500));
  const sql = (extra: string) =>
    `SELECT v.id, v.product_id, p.name AS product_name, v.policy, v.device_class, v.status, v.overall_status, v.summary,
            v.saved_by, v.saved_at, v.created_at${extra}
     FROM compliance_validations v JOIN products p ON p.id = v.product_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY v.created_at DESC
     LIMIT $${params.length}`;
  // Before migration 017 the certificate columns don't exist: keep the list working.
  const res = await query<any>(sql(", v.certificate_id, v.purpose"), params).catch((err) => {
    if (isMissingColumn(err)) return query<any>(sql(""), params);
    throw err;
  });
  return res.rows.map((r) => toSummary(toValidation(r)));
}

/** "Save" button: records who saved it (name asked in the UI) and when. */
export async function saveValidation(
  id: string,
  savedBy: string,
  notes: string | null,
): Promise<ComplianceValidation> {
  const name = savedBy.trim();
  if (!name) throw new ValidationError("Enter your name to save the report.");
  const res = await query(
    `UPDATE compliance_validations
       SET status = 'Saved', saved_by = $2, saved_at = now(), notes = $3
     WHERE id = $1`,
    [id, name, notes?.trim() || null],
  );
  if (res.rowCount === 0) throw new NotFoundError(`Validation ${id} not found`);
  return getValidation(id);
}

/** Only drafts can be discarded; saved reports are kept for the audit trail. */
export async function deleteDraftValidation(id: string): Promise<void> {
  const current = await getValidation(id);
  if (current.status === "Saved")
    throw new ValidationError("Saved reports can't be deleted.");
  await query(
    `DELETE FROM compliance_validations WHERE id = $1 AND status = 'Draft'`,
    [id],
  );
}

/** Latest run per product (any status) — for the product list on the landing page. */
export async function latestPerProduct(): Promise<
  Map<string, ComplianceValidationSummary>
> {
  const res = await query<any>(
    `SELECT DISTINCT ON (v.product_id)
            v.id, v.product_id, p.name AS product_name, v.policy, v.device_class, v.status, v.overall_status, v.summary,
            v.saved_by, v.saved_at, v.created_at
     FROM compliance_validations v JOIN products p ON p.id = v.product_id
     ORDER BY v.product_id, v.created_at DESC`,
  );
  const map = new Map<string, ComplianceValidationSummary>();
  for (const r of res.rows) {
    const v = toValidation(r);
    map.set(v.productId, toSummary(v));
  }
  return map;
}

// ---------- Certification tracking / reports (read-only over existing runs) ----------

/** Light list of every run in the last `months` calendar months (trend chart). */
export async function validationHistory(months = 12): Promise<
  { id: string; productId: string; policy: string; overallStatus: OverallStatus; summary: Record<string, unknown>; createdAt: string }[]
> {
  const res = await query<any>(
    `SELECT id, product_id, policy, overall_status, summary, created_at
       FROM compliance_validations
      WHERE created_at >= date_trunc('month', now()) - make_interval(months => $1::int - 1)
      ORDER BY created_at`,
    [months],
  );
  return res.rows.map((r) => ({
    id: r.id,
    productId: r.product_id,
    policy: r.policy ?? "US-FDA",
    overallStatus: r.overall_status,
    summary: r.summary ?? {},
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }));
}

/**
 * Latest full run per product + policy (drafts included). Used by the Reports module to
 * aggregate results; runs are produced only by the Compliance Validation workflow.
 */
export async function latestFullPerProductPolicy(): Promise<ComplianceValidation[]> {
  const res = await query<any>(
    `SELECT DISTINCT ON (v.product_id, v.policy) v.*, p.name AS product_name
     FROM compliance_validations v JOIN products p ON p.id = v.product_id
     ORDER BY v.product_id, v.policy, v.created_at DESC`,
  );
  return res.rows.map(toValidation);
}

/** Latest renewal reassessment per certificate (full run). */
export async function latestReassessmentPerCertificate(): Promise<
  Map<string, ComplianceValidation>
> {
  const res = await query<any>(
    `SELECT DISTINCT ON (v.certificate_id) v.*, p.name AS product_name
     FROM compliance_validations v JOIN products p ON p.id = v.product_id
     WHERE v.certificate_id IS NOT NULL AND v.purpose = 'renewal-reassessment'
     ORDER BY v.certificate_id, v.created_at DESC`,
  );
  return new Map(res.rows.map((r) => [r.certificate_id as string, toValidation(r)]));
}

/** Every run linked to a certificate, newest first. */
export async function listValidationsForCertificate(
  certificateId: string,
): Promise<ComplianceValidationSummary[]> {
  const res = await query<any>(
    `SELECT v.*, p.name AS product_name
     FROM compliance_validations v JOIN products p ON p.id = v.product_id
     WHERE v.certificate_id = $1
     ORDER BY v.created_at DESC LIMIT 50`,
    [certificateId],
  );
  return res.rows.map((r) => toSummary(toValidation(r)));
}

/**
 * Baseline for "previous vs current requirements": the run for the same product + policy
 * created before `before`. Preference: a run linked to the same certificate, then the
 * latest saved run, then the latest run of any status. Returns the basis used.
 */
export async function findBaselineValidation(opts: {
  productId: string;
  policy: "US-FDA" | "EU-MDR";
  certificateId: string;
  before: string;
  excludeId: string;
}): Promise<{
  validation: ComplianceValidation;
  basis: "linked-to-certificate" | "latest-saved" | "latest-run";
} | null> {
  const attempts: {
    basis: "linked-to-certificate" | "latest-saved" | "latest-run";
    where: string;
  }[] = [
    { basis: "linked-to-certificate", where: "AND v.certificate_id = $5" },
    { basis: "latest-saved", where: "AND v.status = 'Saved'" },
    { basis: "latest-run", where: "" },
  ];
  for (const a of attempts) {
    const params: unknown[] = [opts.productId, opts.policy, opts.before, opts.excludeId];
    if (a.basis === "linked-to-certificate") params.push(opts.certificateId);
    const res = await query<any>(
      `SELECT v.*, p.name AS product_name
       FROM compliance_validations v JOIN products p ON p.id = v.product_id
       WHERE v.product_id = $1 AND v.policy = $2 AND v.created_at < $3 AND v.id <> $4 ${a.where}
       ORDER BY v.created_at DESC LIMIT 1`,
      params,
    );
    if (res.rows.length) return { validation: toValidation(res.rows[0]), basis: a.basis };
  }
  return null;
}

/** Characteristics from the product's last run, used to pre-fill the device profile. */
export async function lastCharacteristics(
  productId: string,
): Promise<Record<string, boolean> | null> {
  // Device profile doesn't depend on the policy, so the latest run of either policy is used.
  const res = await query<{ characteristics: Record<string, boolean> }>(
    `SELECT characteristics FROM compliance_validations WHERE product_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [productId],
  );
  return res.rows[0]?.characteristics ?? null;
}

/** Text passages of a product's files that cite ISO/IEC standards. */
export async function standardCitingChunks(
  productId: string,
  documentIds?: string[] | null,
): Promise<{ fileName: string; text: string }[]> {
  const res = await query<{ file_name: string; chunk_text: string }>(
    `SELECT d.file_name, c.chunk_text
     FROM product_document_chunks c JOIN product_documents d ON d.id = c.document_id
     WHERE c.product_id = $1 AND c.chunk_text ~* '(ISO|IEC)\\s*[0-9]{4,5}'
       AND ($2::uuid[] IS NULL OR c.document_id = ANY($2::uuid[]))`,
    [productId, documentIds ?? null],
  );
  return res.rows.map((r) => ({ fileName: r.file_name, text: r.chunk_text }));
}

/** Vector search over a product's chunks, optionally only within the given documents. */
export async function searchChunksIn(
  productId: string,
  documentIds: string[] | null,
  queryEmbedding: number[],
  topK = 3,
): Promise<
  {
    documentId: string;
    fileName: string;
    docType: string;
    chunkText: string;
    score: number;
  }[]
> {
  const res = await query<any>(
    `SELECT c.document_id, d.file_name, d.doc_type, c.chunk_text, c.embedding <=> $2 AS distance
     FROM product_document_chunks c JOIN product_documents d ON d.id = c.document_id
     WHERE c.product_id = $1 AND ($4::uuid[] IS NULL OR c.document_id = ANY($4::uuid[]))
     ORDER BY c.embedding <=> $2
     LIMIT $3`,
    [productId, `[${queryEmbedding.join(",")}]`, topK, documentIds],
  );
  return res.rows.map((r) => ({
    documentId: r.document_id,
    fileName: r.file_name,
    docType: r.doc_type,
    chunkText: r.chunk_text,
    score: 1 - Number(r.distance),
  }));
}
