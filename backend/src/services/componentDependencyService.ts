import { query } from "../db.js";
import { chatComplete } from "../llm/openaiClient.js";
import {
  getChangeByDisplayId,
  getChangeById,
  type ChangeRow,
} from "../repository/changeRepository.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import { listBom } from "../repository/productDossierRepository.js";
import { changeSkuCounts } from "../repository/skuRepository.js";
import { ensureScope } from "./countryAssessmentService.js";
import { ensureVariantSkus } from "./variantSeed.js";
import { submitChangeRequest } from "./changeAnalysisService.js";
import { buildCertificationRows } from "./certificationService.js";
import { parseMarkets } from "../utils/markets.js";
import { ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

const norm = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");
const MAX_LINKED_PER_CALL = 10;

/** Document types a change of this kind usually affects (demo rule set — RA confirms). */
const DOCS_BY_CHANGE_TYPE: Record<string, string[]> = {
  Supplier: [
    "Bill of materials",
    "Supplier controls / purchasing records",
    "Risk management file",
    "Design verification & validation",
    "Electrical safety & EMC report (if powered)",
  ],
  Material: [
    "Bill of materials",
    "Biocompatibility evaluation",
    "Risk management file",
    "Design verification & validation",
    "Labeling (if the material is listed)",
  ],
  Design: [
    "Design specification",
    "Risk management file",
    "Design verification & validation",
    "Usability engineering file",
    "Instructions for use",
  ],
  Software: [
    "Software documentation",
    "Cybersecurity documentation",
    "Risk management file",
    "Design verification & validation",
    "Instructions for use",
  ],
  Labeling: ["Labeling", "Instructions for use", "UDI records"],
  Packaging: [
    "Packaging / shelf-life validation",
    "Labeling",
    "Sterilization validation (if sterile)",
  ],
  Manufacturing: [
    "Process validation",
    "Device master record",
    "Risk management file",
  ],
  Other: [
    "Bill of materials",
    "Risk management file",
    "Design verification & validation",
  ],
};

export interface SharedProduct {
  productId: string;
  name: string;
  model: string | null;
  match: "same-part" | "possible";
  parts: {
    partNumber: string;
    description: string | null;
    supplier: string | null;
    matchesChanged: string;
  }[];
  skusAffected: number;
  skusTotal: number;
  countries: string[];
  registrations: number;
  documents: {
    documentId: string;
    fileName: string;
    docType: string;
    excerpt: string;
  }[];
  linkedChange: { id: string; status: string } | null;
}

export interface SharedComponentImpact {
  changeId: string;
  changeType: string;
  changedParts: {
    partNumber: string;
    description: string | null;
    supplier: string | null;
  }[];
  /** Why the list may be empty: no specific part identified, or no other product uses it. */
  reason: "ok" | "no-part" | "not-shared";
  products: SharedProduct[];
  totals: {
    products: number;
    skus: number;
    countries: number;
    documents: number;
  };
  docTypesToReview: string[];
  source: "bom";
}

function excerpt(text: string, needles: string[], width = 170): string {
  const t = text.replace(/\s+/g, " ");
  const i = Math.max(
    0,
    ...needles
      .map((n) => t.toUpperCase().indexOf(n.toUpperCase()))
      .filter((x) => x >= 0)
      .slice(0, 1),
  );
  const start = Math.max(0, i - width / 2);
  return `${start > 0 ? "…" : ""}${t.slice(start, start + width).trim()}${start + width < t.length ? "…" : ""}`;
}

async function changedPartsOf(change: ChangeRow) {
  await ensureScope(change.id, change.product_id).catch(() => false);
  const counts = await changeSkuCounts(change.id, change.product_id);
  const parts = (counts?.parts ?? []).filter(Boolean);
  const bom = await listBom(change.product_id);
  return parts.map((p) => {
    const line = bom.find((b) => b.partNumber === p);
    return {
      partNumber: p,
      description: line?.description ?? null,
      supplier: line?.supplier ?? null,
    };
  });
}

/** SKUs, registered countries and documents of one product that use the given parts. */
async function productUsage(productId: string, pns: string[]) {
  await ensureVariantSkus(productId).catch(() => 0);
  const [skus, total, docs] = await Promise.all([
    query<{ n: number; countries: string[] | null; regs: number }>(
      `SELECT count(DISTINCT s.id)::int AS n,
              array_agg(DISTINCT r.country_code) FILTER (WHERE r.country_code IS NOT NULL) AS countries,
              count(r.country_code)::int AS regs
         FROM product_skus s LEFT JOIN sku_registrations r ON r.sku_id = s.id
        WHERE s.product_id = $1 AND s.parts && $2::text[]`,
      [productId, pns],
    ),
    query<{ n: number }>(
      "SELECT count(*)::int AS n FROM product_skus WHERE product_id = $1",
      [productId],
    ),
    query<{
      document_id: string;
      file_name: string;
      doc_type: string;
      chunk_text: string;
    }>(
      `SELECT DISTINCT ON (c.document_id) c.document_id, d.file_name, d.doc_type, c.chunk_text
         FROM product_document_chunks c JOIN product_documents d ON d.id = c.document_id
        WHERE c.product_id = $1 AND c.chunk_text ILIKE ANY($2::text[])
        ORDER BY c.document_id, c.chunk_index
        LIMIT 8`,
      [productId, pns.map((x) => `%${x.replace(/[%_\\]/g, "\\$&")}%`)],
    ),
  ]);
  return {
    skusAffected: skus.rows[0]?.n ?? 0,
    skusTotal: total.rows[0]?.n ?? 0,
    countries: (skus.rows[0]?.countries ?? []).sort(),
    registrations: skus.rows[0]?.regs ?? 0,
    documents: docs.rows.map((d) => ({
      documentId: d.document_id,
      fileName: d.file_name,
      docType: d.doc_type,
      excerpt: excerpt(d.chunk_text, pns),
    })),
  };
}

export async function getSharedComponentImpact(
  displayId: string,
): Promise<SharedComponentImpact> {
  const change = await getChangeByDisplayId(displayId);
  const changed = await changedPartsOf(change);
  const empty = (
    reason: SharedComponentImpact["reason"],
  ): SharedComponentImpact => ({
    changeId: change.display_id ?? change.id,
    changeType: change.change_type,
    changedParts: changed,
    reason,
    products: [],
    totals: { products: 0, skus: 0, countries: 0, documents: 0 },
    docTypesToReview:
      DOCS_BY_CHANGE_TYPE[change.change_type] ?? DOCS_BY_CHANGE_TYPE.Other,
    source: "bom",
  });
  if (!changed.length) return empty("no-part");

  // 1) Same part number in other products' BOMs
  const exact = await query<{
    product_id: string;
    name: string;
    model: string | null;
    part_number: string;
    description: string | null;
    supplier: string | null;
    norm: string;
  }>(
    `SELECT b.product_id, p.name, p.model, b.part_number, b.description, b.supplier,
            regexp_replace(upper(b.part_number), '[^A-Z0-9]', '', 'g') AS norm
       FROM product_bom_items b JOIN products p ON p.id = b.product_id
      WHERE b.product_id <> $1 AND b.part_number IS NOT NULL
        AND regexp_replace(upper(b.part_number), '[^A-Z0-9]', '', 'g') = ANY($2::text[])`,
    [change.product_id, changed.map((c) => norm(c.partNumber))],
  );

  // 2) Possible matches: other part number, same description and same supplier
  const withDesc = changed.filter((c) => c.description && c.supplier);
  const possible = withDesc.length
    ? await query<{
        product_id: string;
        name: string;
        model: string | null;
        part_number: string;
        description: string | null;
        supplier: string | null;
        key: string;
      }>(
        `SELECT b.product_id, p.name, p.model, b.part_number, b.description, b.supplier,
                lower(trim(b.description)) || '|' || lower(trim(b.supplier)) AS key
           FROM product_bom_items b JOIN products p ON p.id = b.product_id
          WHERE b.product_id <> $1 AND b.part_number IS NOT NULL
            AND lower(trim(b.description)) || '|' || lower(trim(coalesce(b.supplier, ''))) = ANY($2::text[])
            AND NOT (regexp_replace(upper(b.part_number), '[^A-Z0-9]', '', 'g') = ANY($3::text[]))`,
        [
          change.product_id,
          withDesc.map(
            (c) =>
              `${c.description!.trim().toLowerCase()}|${c.supplier!.trim().toLowerCase()}`,
          ),
          changed.map((c) => norm(c.partNumber)),
        ],
      )
    : { rows: [] };

  const byProduct = new Map<string, SharedProduct>();
  const add = (
    r: {
      product_id: string;
      name: string;
      model: string | null;
      part_number: string;
      description: string | null;
      supplier: string | null;
    },
    match: SharedProduct["match"],
    matchesChanged: string,
  ) => {
    let p = byProduct.get(r.product_id);
    if (!p) {
      p = {
        productId: r.product_id,
        name: r.name,
        model: r.model,
        match,
        parts: [],
        skusAffected: 0,
        skusTotal: 0,
        countries: [],
        registrations: 0,
        documents: [],
        linkedChange: null,
      };
      byProduct.set(r.product_id, p);
    }
    if (match === "same-part") p.match = "same-part"; // a product with any exact match counts as exact
    if (!p.parts.some((x) => x.partNumber === r.part_number))
      p.parts.push({
        partNumber: r.part_number,
        description: r.description,
        supplier: r.supplier,
        matchesChanged,
      });
  };
  for (const r of exact.rows)
    add(
      r,
      "same-part",
      changed.find((c) => norm(c.partNumber) === r.norm)!.partNumber,
    );
  for (const r of possible.rows) {
    const c = withDesc.find(
      (x) =>
        `${x.description!.trim().toLowerCase()}|${x.supplier!.trim().toLowerCase()}` ===
        r.key,
    );
    if (c) add(r, "possible", c.partNumber);
  }
  if (!byProduct.size) return empty("not-shared");

  // Linked changes already created from this change
  const links = await query<{
    product_id: string;
    display_id: string | null;
    id: string;
    status: string;
  }>(
    `SELECT c.product_id, c.display_id, c.id, c.status
       FROM change_links l JOIN changes c ON c.id = l.child_change_id
      WHERE l.parent_change_id = $1 AND c.archived_at IS NULL`,
    [change.id],
  ).catch(() => ({
    rows: [] as {
      product_id: string;
      display_id: string | null;
      id: string;
      status: string;
    }[],
  })); // before migration 015

  // 3) Per product: SKUs, countries, documents mentioning the part
  for (const p of byProduct.values()) {
    const usage = await productUsage(
      p.productId,
      p.parts.map((x) => x.partNumber),
    );
    p.skusAffected = usage.skusAffected;
    p.skusTotal = usage.skusTotal;
    p.countries = usage.countries;
    p.registrations = usage.registrations;
    p.documents = usage.documents;
    const link = links.rows.find((l) => l.product_id === p.productId);
    p.linkedChange = link
      ? { id: link.display_id ?? link.id, status: link.status }
      : null;
  }

  const products = [...byProduct.values()].sort((a, b) =>
    a.match === b.match
      ? b.skusAffected - a.skusAffected
      : a.match === "same-part"
        ? -1
        : 1,
  );
  const sure = products.filter((p) => p.match === "same-part");
  return {
    ...empty("ok"),
    products,
    totals: {
      products: sure.length,
      skus: sure.reduce((n, p) => n + p.skusAffected, 0),
      countries: new Set(sure.flatMap((p) => p.countries)).size,
      documents: sure.reduce((n, p) => n + p.documents.length, 0),
    },
  };
}

/** Creates one change request per selected product, linked to the original change. */
export async function createLinkedChanges(
  displayId: string,
  productIds: string[],
  createdBy?: string | null,
) {
  const parent = await getChangeByDisplayId(displayId);
  const impact = await getSharedComponentImpact(displayId);
  const ids = [...new Set(productIds)];
  if (!ids.length) throw new ValidationError("Select at least one product.");
  if (ids.length > MAX_LINKED_PER_CALL)
    throw new ValidationError(
      `Select at most ${MAX_LINKED_PER_CALL} products at a time.`,
    );

  const created: { productId: string; changeId: string; product: string }[] =
    [];
  const skipped: { productId: string; reason: string }[] = [];
  for (const pid of ids) {
    const p = impact.products.find((x) => x.productId === pid);
    if (!p) {
      skipped.push({
        productId: pid,
        reason: "This product doesn't use the changed part.",
      });
      continue;
    }
    if (p.linkedChange) {
      skipped.push({
        productId: pid,
        reason: `Already linked: ${p.linkedChange.id}`,
      });
      continue;
    }
    const parts = p.parts.map((x) => x.partNumber);
    const description =
      `Linked change from ${impact.changeId}: the shared part ${parts.join(", ")} also used in this product is changing.\n\n` +
      `Original change (${parent.product_name}): ${parent.description}`;
    const result = await submitChangeRequest({
      productId: pid,
      changeType: parent.change_type_auto ? undefined : parent.change_type,
      title: `Shared part ${parts.join(", ")} — linked to ${impact.changeId}`,
      changeDescription: description.slice(0, 4000),
      owner: parent.owner ?? undefined,
      targetMarkets: parseMarkets(parent.target_markets ?? undefined),
      productDetection: {
        matchedBy: "shared-part",
        product: p.name,
        evidence: [`BOM uses ${parts.join(", ")}`],
      },
    });
    await query(
      `INSERT INTO change_links (parent_change_id, child_change_id, reason, parts, created_by)
       VALUES ($1, $2, 'shared-part', $3, $4) ON CONFLICT DO NOTHING`,
      [parent.id, result.changeId, parts, createdBy?.trim() || null],
    );
    await logAuditEvent({
      changeId: parent.id,
      source: "linked-change-created",
      detail: {
        child: result.detail.id,
        productId: pid,
        product: p.name,
        parts,
        match: p.match,
        createdBy: createdBy ?? null,
      },
    });
    await logAuditEvent({
      changeId: result.changeId,
      source: "linked-from-change",
      detail: { parent: impact.changeId, parts },
    });
    created.push({
      productId: pid,
      changeId: result.detail.id,
      product: p.name,
    });
  }
  return { created, skipped };
}

/** For the header: the change this one was created from, and the changes created from it. */
export async function getChangeLinks(displayId: string) {
  const change = await getChangeByDisplayId(displayId);
  const rows = await query<{
    dir: "parent" | "child";
    id: string;
    display_id: string | null;
    product_name: string;
    status: string;
    parts: string[];
  }>(
    `SELECT 'child' AS dir, c.id, c.display_id, p.name AS product_name, c.status, l.parts
       FROM change_links l JOIN changes c ON c.id = l.child_change_id JOIN products p ON p.id = c.product_id
      WHERE l.parent_change_id = $1 AND c.archived_at IS NULL
     UNION ALL
     SELECT 'parent', c.id, c.display_id, p.name, c.status, l.parts
       FROM change_links l JOIN changes c ON c.id = l.parent_change_id JOIN products p ON p.id = c.product_id
      WHERE l.child_change_id = $1 AND c.archived_at IS NULL`,
    [change.id],
  ).catch(() => ({ rows: [] as never[] })); // before migration 015
  const map = (r: (typeof rows.rows)[number]) => ({
    id: r.display_id ?? r.id,
    product: r.product_name,
    status: r.status,
    parts: r.parts,
  });
  return {
    parent: rows.rows.filter((r) => r.dir === "parent").map(map)[0] ?? null,
    children: rows.rows.filter((r) => r.dir === "child").map(map),
  };
}

export async function suggestRelatedEffects(displayId: string) {
  const change = await getChangeByDisplayId(displayId);
  const full = await getChangeById(change.id);
  const [bom, changed] = await Promise.all([
    listBom(change.product_id),
    changedPartsOf(change),
  ]);
  if (!bom.length)
    return { effects: [], note: "This product has no BOM on file." };
  const system = [
    "You are a medical device design engineer. Given a product BOM and a proposed change, list the OTHER parts or functions",
    "of the same product that may be affected and need checking. Be specific and brief. Use only parts from the BOM.",
    'Return JSON only: {"effects":[{"partNumber":"<BOM part number or empty>","area":"short name","reason":"one sentence"}]}. At most 6.',
  ].join(" ");
  const user = [
    `PRODUCT: ${full.product_name}`,
    `CHANGE (${full.change_type}): ${full.description.slice(0, 2000)}`,
    `CHANGED PARTS: ${changed.map((c) => `${c.partNumber} ${c.description ?? ""}`).join("; ") || "not identified"}`,
    "BOM:",
    ...bom.map(
      (b) =>
        `- ${b.partNumber ?? "?"}: ${b.description ?? ""} (${b.supplier ?? "—"})`,
    ),
  ].join("\n");
  try {
    const parsed = JSON.parse(
      await chatComplete(system, user, { jsonMode: true, temperature: 0.2 }),
    ) as {
      effects?: { partNumber?: string; area?: string; reason?: string }[];
    };
    const inBom = new Set(
      bom.map((b) => b.partNumber).filter(Boolean) as string[],
    );
    const changedSet = new Set(changed.map((c) => c.partNumber));
    const effects = (parsed.effects ?? [])
      .map((e) => ({
        partNumber:
          e.partNumber &&
          inBom.has(e.partNumber) &&
          !changedSet.has(e.partNumber)
            ? e.partNumber
            : null,
        description:
          bom.find((b) => b.partNumber === e.partNumber)?.description ?? null,
        area: String(e.area ?? "").slice(0, 80),
        reason: String(e.reason ?? "").slice(0, 300),
      }))
      .filter((e) => e.area || e.reason)
      .slice(0, 6);
    await logAuditEvent({
      changeId: change.id,
      source: "related-effects-suggested",
      detail: { count: effects.length },
    });
    return { effects, note: "AI-suggested — confirm with engineering." };
  } catch (err) {
    logger.warn("Related effects suggestion failed", { error: String(err) });
    throw new ValidationError(
      `Couldn't get suggestions right now (${err instanceof Error ? err.message : String(err)}).`,
    );
  }
}

// ---------- Component-centric view (no change request needed) ----------

/**
 * Components (BOM part numbers, compared without case/spaces/dashes) and how many products
 * use each. Without a search: only parts shared by 2+ products. With a search: any part
 * whose number or description matches.
 */
export async function listComponents(search?: string | null) {
  const q = (search ?? "").trim();
  const res = await query<{
    norm: string;
    part_number: string;
    description: string | null;
    supplier: string | null;
    products: number;
    product_names: string[];
  }>(
    `SELECT regexp_replace(upper(b.part_number), '[^A-Z0-9]', '', 'g') AS norm,
            min(b.part_number) AS part_number,
            min(b.description) AS description,
            min(b.supplier) AS supplier,
            count(DISTINCT b.product_id)::int AS products,
            array_agg(DISTINCT p.name) AS product_names
       FROM product_bom_items b JOIN products p ON p.id = b.product_id
      WHERE b.part_number IS NOT NULL AND trim(b.part_number) <> ''
        AND ($1 = '' OR b.part_number ILIKE $2 OR b.description ILIKE $2)
      GROUP BY 1
     HAVING $1 <> '' OR count(DISTINCT b.product_id) >= 2
      ORDER BY count(DISTINCT b.product_id) DESC, min(b.part_number)
      LIMIT 200`,
    [q, `%${q.replace(/[%_\\]/g, "\\$&")}%`],
  );
  return res.rows.map((r) => ({
    partNumber: r.part_number,
    description: r.description,
    supplier: r.supplier,
    productCount: r.products,
    products: (r.product_names ?? []).sort(),
  }));
}

/**
 * "If this component changes, which products may be affected?" — every product whose BOM
 * uses the part, with SKUs, registered countries, documents mentioning the part, its
 * tracked certifications and its latest compliance / reassessment status.
 */
export async function getComponentImpact(partNumber: string) {
  const pn = partNumber.trim();
  if (!pn) throw new ValidationError("Enter a part number.");
  const rows = await query<{
    product_id: string;
    name: string;
    model: string | null;
    product_line: string | null;
    part_number: string;
    description: string | null;
    supplier: string | null;
  }>(
    `SELECT b.product_id, p.name, p.model, p.product_line, b.part_number, b.description, b.supplier
       FROM product_bom_items b JOIN products p ON p.id = b.product_id
      WHERE b.part_number IS NOT NULL
        AND regexp_replace(upper(b.part_number), '[^A-Z0-9]', '', 'g') = $1
      ORDER BY p.name`,
    [norm(pn)],
  );
  const { rows: certs } = await buildCertificationRows();

  const byProduct = new Map<string, (typeof rows.rows)[number][]>();
  for (const r of rows.rows)
    byProduct.set(r.product_id, [...(byProduct.get(r.product_id) ?? []), r]);

  const products = [];
  for (const [productId, lines] of byProduct) {
    const pns = [...new Set(lines.map((l) => l.part_number))];
    const usage = await productUsage(productId, pns);
    const pc = certs.filter((c) => c.productId === productId);
    products.push({
      productId,
      name: lines[0].name,
      model: lines[0].model,
      productLine: lines[0].product_line,
      bomLines: lines.map((l) => ({
        partNumber: l.part_number,
        description: l.description,
        supplier: l.supplier,
      })),
      ...usage,
      certifications: pc.map((c) => ({
        id: c.id,
        geography: c.geography,
        countryCode: c.countryCode,
        certType: c.certType,
        expiresOn: c.expiresOn,
        daysRemaining: c.daysRemaining,
        status: c.status,
        complianceStatus: c.latestValidation?.overallStatus ?? null,
        validationId: c.latestValidation?.id ?? null,
        readiness: c.readiness,
      })),
    });
  }
  const first = rows.rows[0];
  return {
    component: {
      partNumber: first?.part_number ?? pn,
      description: first?.description ?? null,
      supplier: first?.supplier ?? null,
    },
    products,
    totals: {
      products: products.length,
      skus: products.reduce((n, p) => n + p.skusAffected, 0),
      countries: new Set(products.flatMap((p) => p.countries)).size,
      documents: products.reduce((n, p) => n + p.documents.length, 0),
      certifications: products.reduce((n, p) => n + p.certifications.length, 0),
    },
    source: "bom" as const,
  };
}
