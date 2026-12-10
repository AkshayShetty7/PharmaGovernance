/**
 * Certification tracking + renewal / recertification reassessment.
 *
 * - Tracking: product certificates that have a geography (product_certificates.country_code)
 *   with a status derived from the expiry date and the thresholds in app_settings.
 * - Reassessment: NOT a second compliance engine. It starts the existing Compliance
 *   Validation run (runValidation) for the certificate's product and policy, linked to the
 *   certificate, and then reads the stored result: findings, checklist, standards and the
 *   regulation snapshot the run used.
 * - Previous vs current requirements: compares the regulation snapshot of the reassessment
 *   with the snapshot stored in a baseline run (see findBaselineValidation).
 */
import {
  certificateHistory,
  getTrackedCertificate,
  listTrackedCertificates,
  type TrackedCertificate,
} from "../repository/certificationRepository.js";
import {
  findBaselineValidation,
  getValidation,
  latestFullPerProductPolicy,
  latestReassessmentPerCertificate,
  listValidationsForCertificate,
  type ComplianceValidation,
  type ComplianceValidationSummary,
  type OverallStatus,
} from "../repository/complianceRepository.js";
import { listDocuments } from "../repository/productDossierRepository.js";
import { getProductById } from "../repository/productRepository.js";
import { getSetting } from "../repository/settingsRepository.js";
import { countryByCode } from "../utils/countries.js";
import { ValidationError } from "../utils/errors.js";
import { rethrowIfMigrationMissing } from "../utils/migrationCheck.js";
import { runValidation } from "./complianceValidationService.js";
import { getDocumentReviews } from "./documentReviewService.js";
import type { Policy } from "../compliance/rules.js";

// ---------- Types ----------

export interface CertificationThresholds {
  /** Days to expiry at or below which a certificate is "Expiring Soon". */
  expiringSoonDays: number;
  /** Days to expiry at or below which renewal / recertification is due (preparation window). */
  renewalDueDays: number;
}

export const THRESHOLDS_KEY = "certification.thresholds";
const DEFAULT_THRESHOLDS: CertificationThresholds = {
  expiringSoonDays: 90,
  renewalDueDays: 180,
};

export type CertificationStatus =
  | "Active"
  | "Expiring Soon"
  | "Renewal Due"
  | "Recertification Due"
  | "Expired"
  | "Suspended"
  | "Withdrawn";

/** Mapped 1:1 from the reassessment's overallStatus — no scoring. */
export type Readiness =
  | "Ready"
  | "Review needed"
  | "Not ready"
  | "Not assessed"
  | "Not supported";

export interface ValidationRef {
  id: string;
  overallStatus: OverallStatus;
  status: "Draft" | "Saved";
  createdAt: string;
  purpose: string;
  documentsRequiringUpdate: number;
  missingDocuments: number;
}

export interface CertificationRow {
  id: string;
  productId: string;
  productName: string;
  productModel: string;
  productLine: string;
  countryCode: string;
  geography: string;
  authority: string;
  certType: string;
  certNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  recordStatus: string;
  status: CertificationStatus;
  daysRemaining: number | null;
  renewalPathway: string | null;
  /** Text for the "Renewal / Recertification Requirement" column. */
  renewalRequirement: string;
  /** Compliance Validation policy used for reassessment, null when not supported. */
  policy: Policy | null;
  reassessmentSupported: boolean;
  latestValidation: ValidationRef | null;
  latestReassessment: ValidationRef | null;
  readiness: Readiness;
  nextAction: string;
  /**
   * True for an expired record that a newer certificate of the same product and geography
   * has replaced (e.g. MDD → MDR CE). Shown as certification history, not tracked.
   */
  superseded: boolean;
}

// ---------- Helpers ----------

const POLICY_BY_COUNTRY: Record<string, Policy> = { US: "US-FDA", EU: "EU-MDR" };
export const policyForCountry = (code: string | null): Policy | null =>
  (code && POLICY_BY_COUNTRY[code.toUpperCase()]) || null;
/**
 * Policy for a certificate's reassessment. EU IVDR certificates are excluded: Compliance
 * Validation's EU policy checks the MDR (2017/745), not the IVDR (2017/746).
 */
export const policyForCertificate = (code: string | null, certType: string): Policy | null =>
  /IVDR/i.test(certType) ? null : policyForCountry(code);
export const countryForPolicy = (p: Policy) => (p === "US-FDA" ? "US" : "EU");

export function geographyName(code: string): string {
  if (code === "GLOBAL") return "Global (QMS)";
  return countryByCode(code)?.name ?? code;
}

export async function getThresholds(): Promise<CertificationThresholds> {
  const raw = await getSetting<Partial<CertificationThresholds> | null>(
    THRESHOLDS_KEY,
    null,
  ).catch(() => null);
  const n = (v: unknown, f: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : f;
  const soon = n(raw?.expiringSoonDays, DEFAULT_THRESHOLDS.expiringSoonDays);
  return {
    expiringSoonDays: soon,
    renewalDueDays: Math.max(soon, n(raw?.renewalDueDays, DEFAULT_THRESHOLDS.renewalDueDays)),
  };
}

const DAY = 86_400_000;
export function daysUntil(date: string | null, today = new Date()): number | null {
  if (!date) return null;
  const t = Date.parse(today.toISOString().slice(0, 10));
  return Math.round((Date.parse(date) - t) / DAY);
}

export function deriveStatus(
  c: Pick<TrackedCertificate, "status" | "expiresOn" | "renewalPathway">,
  days: number | null,
  t: CertificationThresholds,
): CertificationStatus {
  if (c.status === "Suspended" || c.status === "Withdrawn") return c.status;
  if (c.status === "Expired" || (days !== null && days < 0)) return "Expired";
  if (days === null) return "Active"; // no expiry date (e.g. FDA 510(k) / PMA)
  if (days <= t.expiringSoonDays) return "Expiring Soon";
  if (days <= t.renewalDueDays && c.renewalPathway !== "None")
    return c.renewalPathway === "Recertification" ? "Recertification Due" : "Renewal Due";
  return "Active";
}

const READINESS: Record<OverallStatus, Readiness> = {
  Compliant: "Ready",
  "Needs review": "Review needed",
  "Gaps found": "Not ready",
};

// ---------- Reading a Compliance Validation result ----------

export interface DocumentUpdate {
  fileName: string;
  docType: string;
  items: {
    findingId: string;
    requirement: string;
    citation: string;
    status: string;
    requiredUpdate: string;
    /** Passage of the document the validation cited (the section to change). */
    excerpt: string | null;
  }[];
}

export interface ValidationAnalysis {
  counts: {
    requirementsEvaluated: number;
    met: number;
    partial: number;
    notMet: number;
    notAssessable: number;
  };
  compliant: AnalysisFinding[];
  nonCompliant: AnalysisFinding[];
  partiallyCompliant: AnalysisFinding[];
  notAssessable: AnalysisFinding[];
  missingDocuments: { key: string; label: string; basis: string }[];
  documentsRequiringUpdate: DocumentUpdate[];
  /** Gaps whose finding doesn't point at a specific uploaded document. */
  gapsWithoutDocument: AnalysisFinding[];
  outdatedStandards: { standard: string; expected: string; cited: string[]; files: string[] }[];
  recommendedActions: string[];
}

export interface AnalysisFinding {
  id: string;
  area: string;
  requirement: string;
  citation: string;
  status: string;
  rationale: string;
  requiredUpdate: string;
  verified: boolean;
}

const asFinding = (f: any): AnalysisFinding => ({
  id: String(f.id ?? ""),
  area: String(f.area ?? ""),
  requirement: String(f.requirement ?? ""),
  citation: String(f.citation ?? ""),
  status: String(f.status ?? ""),
  rationale: String(f.rationale ?? ""),
  requiredUpdate: String(f.requiredUpdate ?? ""),
  verified: Boolean(f.verified),
});

/** "IP-410_Technical_File (seed).txt (Technical file)" → file + type. */
function parseDocTitle(title: string): { fileName: string; docType: string } {
  const m = title.match(/^(.*) \(([^()]*)\)$/);
  return m ? { fileName: m[1], docType: m[2] } : { fileName: title, docType: "" };
}

/**
 * Turns a stored Compliance Validation run into the reassessment view: which requirements
 * are met / not met, which documents (and cited passages) need updating, what is missing.
 * Purely a read of the existing result — no new judgement.
 */
export function analyzeValidation(v: ComplianceValidation): ValidationAnalysis {
  const findings = (v.findings as any[]).map((f) => ({ raw: f, f: asFinding(f) }));
  const sources = new Map(
    (v.sources as any[]).map((s) => [String(s.id), s as { kind: string; title: string; excerpt?: string }]),
  );
  const by = (st: string) => findings.filter((x) => x.f.status === st).map((x) => x.f);

  const docs = new Map<string, DocumentUpdate>();
  const gapsWithoutDocument: AnalysisFinding[] = [];
  for (const { raw, f } of findings) {
    if (f.status !== "Not met" && f.status !== "Partially met") continue;
    if (f.area === "Required documents") continue; // listed under missing documents
    const docSources = ((raw.sourceIds ?? []) as string[])
      .map((id) => sources.get(id))
      .filter((s): s is NonNullable<typeof s> => !!s && s.kind === "product-document");
    if (!docSources.length) {
      gapsWithoutDocument.push(f);
      continue;
    }
    for (const s of docSources) {
      const { fileName, docType } = parseDocTitle(s.title);
      let d = docs.get(fileName);
      if (!d) docs.set(fileName, (d = { fileName, docType, items: [] }));
      if (!d.items.some((i) => i.findingId === f.id))
        d.items.push({
          findingId: f.id,
          requirement: f.requirement,
          citation: f.citation,
          status: f.status,
          requiredUpdate: f.requiredUpdate,
          excerpt: s.excerpt ?? null,
        });
    }
  }

  const outdatedStandards = (v.standards as any[])
    .filter((s) => s.status === "outdated")
    .map((s) => ({
      standard: String(s.standard),
      expected: String(s.expected),
      cited: (s.cited ?? []) as string[],
      files: (s.files ?? []) as string[],
    }));
  for (const s of outdatedStandards) {
    for (const file of s.files) {
      let d = docs.get(file);
      if (!d) docs.set(file, (d = { fileName: file, docType: "", items: [] }));
      d.items.push({
        findingId: `std:${s.standard}`,
        requirement: `${s.standard} edition`,
        citation: s.expected,
        status: "Partially met",
        requiredUpdate: `Update references to ${s.expected} (or record the gap assessment).`,
        excerpt: `Cites ${s.cited.join(", ")}`,
      });
    }
  }

  const missingDocuments = (v.checklist as any[])
    .filter((i) => i.required && i.status === "missing")
    .map((i) => ({ key: String(i.key), label: String(i.label), basis: String(i.basis ?? "") }));

  const documentsRequiringUpdate = [...docs.values()].sort((a, b) => b.items.length - a.items.length);
  const notAssessable = by("Not assessable");

  const recommendedActions: string[] = [];
  if (missingDocuments.length)
    recommendedActions.push(
      `Provide the missing document${missingDocuments.length === 1 ? "" : "s"}: ${missingDocuments.map((m) => m.label).join(", ")}.`,
    );
  for (const d of documentsRequiringUpdate)
    recommendedActions.push(
      `Update ${d.fileName} — ${d.items.length} requirement${d.items.length === 1 ? "" : "s"} (${d.items
        .map((i) => i.requirement)
        .slice(0, 3)
        .join("; ")}${d.items.length > 3 ? "; …" : ""}).`,
    );
  if (gapsWithoutDocument.length)
    recommendedActions.push(
      `Resolve ${gapsWithoutDocument.length} gap${gapsWithoutDocument.length === 1 ? "" : "s"} not tied to a specific document (see findings).`,
    );
  if (notAssessable.length)
    recommendedActions.push(
      `Regulatory Affairs to review ${notAssessable.length} requirement${notAssessable.length === 1 ? "" : "s"} the validation could not assess.`,
    );
  if (!recommendedActions.length && v.overallStatus === "Compliant")
    recommendedActions.push("No document gaps found. Have Regulatory Affairs confirm the findings before preparing the submission.");

  const s = v.summary as Record<string, number>;
  return {
    counts: {
      requirementsEvaluated: findings.length,
      met: s.met ?? by("Met").length,
      partial: s.partial ?? by("Partially met").length,
      notMet: s.notMet ?? by("Not met").length,
      notAssessable: s.notAssessable ?? notAssessable.length,
    },
    compliant: by("Met"),
    nonCompliant: by("Not met"),
    partiallyCompliant: by("Partially met"),
    notAssessable,
    missingDocuments,
    documentsRequiringUpdate,
    gapsWithoutDocument,
    outdatedStandards,
    recommendedActions,
  };
}

function ref(v: ComplianceValidation | null | undefined): ValidationRef | null {
  if (!v) return null;
  const a = analyzeValidation(v);
  return {
    id: v.id,
    overallStatus: v.overallStatus,
    status: v.status,
    createdAt: v.createdAt,
    purpose: v.purpose,
    documentsRequiringUpdate: a.documentsRequiringUpdate.length,
    missingDocuments: a.missingDocuments.length,
  };
}

function nextActionFor(
  status: CertificationStatus,
  pathway: string | null,
  policy: Policy | null,
  reassessment: ValidationRef | null,
  thresholds: CertificationThresholds,
  days: number | null,
): string {
  const path = pathway && pathway !== "None" ? pathway.toLowerCase() : null;
  if (status === "Suspended" || status === "Withdrawn")
    return `Certificate ${status.toLowerCase()} — Regulatory Affairs to review`;
  if (status === "Active") {
    if (days === null) return "None — no expiry date on record";
    if (pathway === "None") return "None — no renewal planned (pathway: None)";
    return `None — preparation window opens ${days - thresholds.renewalDueDays} days from now`;
  }
  const pathText = path ?? "renewal pathway (not set)";
  if (!pathway) {
    if (status === "Expired") return "Expired — set the renewal pathway and plan next steps";
  }
  if (!policy) return `Plan ${pathText} (document reassessment not supported for this geography)`;
  if (!reassessment) return `Run renewal reassessment, then prepare ${pathText}`;
  const docs = reassessment.documentsRequiringUpdate + reassessment.missingDocuments;
  if (reassessment.overallStatus === "Gaps found")
    return `Resolve gaps (${docs} document${docs === 1 ? "" : "s"} to update / provide) before ${pathText}`;
  if (reassessment.overallStatus === "Needs review")
    return `Regulatory Affairs to review reassessment findings before ${pathText}`;
  return `Prepare ${pathText} submission`;
}

function renewalRequirementText(c: TrackedCertificate): string {
  if (c.renewalPathway) return c.renewalPathway;
  return c.expiresOn ? "Not set" : "No expiry";
}

// ---------- Tracking ----------

export async function buildCertificationRows(): Promise<{
  thresholds: CertificationThresholds;
  /** Current (not superseded) records. */
  rows: CertificationRow[];
  /** Including superseded history records. */
  allRows: CertificationRow[];
  latestByProductPolicy: Map<string, ComplianceValidation>;
}> {
  const [thresholds, certs, latest, reassessments] = await Promise.all([
    getThresholds(),
    listTrackedCertificates(),
    latestFullPerProductPolicy(),
    latestReassessmentPerCertificate(),
  ]).catch(rethrowIfMigrationMissing);
  const latestByProductPolicy = new Map(latest.map((v) => [`${v.productId}|${v.policy}`, v]));
  const all = certs.map((c) => toRow(c, thresholds, latestByProductPolicy, reassessments));
  for (const r of all) {
    r.superseded =
      r.status === "Expired" &&
      all.some(
        (o) =>
          o.id !== r.id &&
          o.productId === r.productId &&
          o.countryCode === r.countryCode &&
          o.status !== "Expired" &&
          (o.issuedOn ?? "") > (r.issuedOn ?? ""),
      );
  }
  // Tracking, KPIs and reports use current records only; history keeps the rest.
  return { thresholds, rows: all.filter((r) => !r.superseded), allRows: all, latestByProductPolicy };
}

function toRow(
  c: TrackedCertificate,
  thresholds: CertificationThresholds,
  latestByProductPolicy: Map<string, ComplianceValidation>,
  reassessments: Map<string, ComplianceValidation>,
): CertificationRow {
  const countryCode = c.countryCode ?? "";
  const days = daysUntil(c.expiresOn);
  const status = deriveStatus(c, days, thresholds);
  const policy = policyForCertificate(countryCode, c.certType);
  const latestValidation = policy ? ref(latestByProductPolicy.get(`${c.productId}|${policy}`)) : null;
  const latestReassessment = ref(reassessments.get(c.id));
  const readiness: Readiness = !policy
    ? "Not supported"
    : latestReassessment
      ? READINESS[latestReassessment.overallStatus]
      : "Not assessed";
  return {
    id: c.id,
    productId: c.productId,
    productName: c.productName,
    productModel: c.productModel,
    productLine: c.productLine,
    countryCode,
    geography: geographyName(countryCode),
    authority: c.authority || countryByCode(countryCode)?.authority || "—",
    certType: c.certType,
    certNumber: c.certNumber,
    issuedOn: c.issuedOn,
    expiresOn: c.expiresOn,
    recordStatus: c.status,
    status,
    daysRemaining: days,
    renewalPathway: c.renewalPathway,
    renewalRequirement: renewalRequirementText(c),
    policy,
    reassessmentSupported: Boolean(policy),
    latestValidation,
    latestReassessment,
    readiness,
    nextAction: nextActionFor(status, c.renewalPathway, policy, latestReassessment, thresholds, days),
    superseded: false,
  };
}

const VALID: CertificationStatus[] = ["Active", "Expiring Soon", "Renewal Due", "Recertification Due"];

/** Dashboard payload: KPIs, all tracked certifications and the upcoming-renewal list. */
export async function getCertificationTracking() {
  const { thresholds, rows } = await buildCertificationRows();
  const live = rows.filter((r) => r.status !== "Withdrawn");
  const count = (s: CertificationStatus) => rows.filter((r) => r.status === s).length;
  const upcoming = rows
    .filter(
      (r) =>
        r.expiresOn &&
        r.daysRemaining !== null &&
        r.daysRemaining <= thresholds.renewalDueDays &&
        r.status !== "Withdrawn" &&
        r.renewalPathway !== "None",
    )
    .sort((a, b) => (a.daysRemaining ?? 0) - (b.daysRemaining ?? 0));
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort();
  // Document review status per product (shown in the product dropdown). A failure here
  // must not take the certification dashboard down, so it is reported instead.
  let documentReview: Awaited<ReturnType<typeof getDocumentReviews>> | null = null;
  let documentReviewError: string | null = null;
  try {
    documentReview = await getDocumentReviews([...new Set(rows.map((r) => r.productId))]);
  } catch (err) {
    documentReviewError = err instanceof Error ? err.message : String(err);
  }
  return {
    thresholds,
    documents: documentReview?.byProduct ?? {},
    documentSummary: documentReview?.summary ?? null,
    documentStandardsDisclaimer: documentReview?.standardsDisclaimer ?? null,
    documentReviewError,
    summary: {
      totalRegisteredProducts: new Set(live.map((r) => r.productId)).size,
      activeCertifications: rows.filter((r) => VALID.includes(r.status)).length,
      expiringSoon: count("Expiring Soon"),
      expired: count("Expired"),
      renewalsDue: count("Renewal Due") + count("Recertification Due"),
      countriesCovered: new Set(live.map((r) => r.countryCode).filter((c) => c && c !== "GLOBAL")).size,
      totalCertifications: rows.length,
    },
    rows,
    upcomingIds: upcoming.map((r) => r.id),
    filterOptions: {
      products: uniq(rows.map((r) => r.productName)),
      geographies: uniq(rows.map((r) => r.countryCode)).map((code) => ({ code, name: geographyName(code) })),
      authorities: uniq(rows.map((r) => r.authority)),
      statuses: ["Active", "Expiring Soon", "Renewal Due", "Recertification Due", "Expired", "Suspended", "Withdrawn"],
      pathways: uniq(rows.map((r) => r.renewalRequirement)),
    },
  };
}

// ---------- Detail ----------

export async function getCertificationDetail(certId: string) {
  const cert = await getTrackedCertificate(certId);
  const { thresholds, allRows } = await buildCertificationRows();
  const row = allRows.find((r) => r.id === certId);
  if (!row) throw new ValidationError("This certificate has no geography set, so it isn't tracked. Set its geography first.");
  const [product, documents, history, linkedRuns] = await Promise.all([
    getProductById(cert.productId),
    listDocuments(cert.productId),
    certificateHistory(cert.productId, row.countryCode, cert.id),
    listValidationsForCertificate(cert.id).catch(() => [] as ComplianceValidationSummary[]),
  ]);
  if (row.superseded) row.nextAction = "None — superseded by a newer certificate (history record)";
  return {
    thresholds,
    certification: row,
    notes: cert.notes,
    product,
    documents,
    history: history.map((h) => {
      const days = daysUntil(h.expiresOn);
      return {
        id: h.id,
        certType: h.certType,
        certNumber: h.certNumber,
        authority: h.authority,
        issuedOn: h.issuedOn,
        expiresOn: h.expiresOn,
        status: deriveStatus(h, days, thresholds),
      };
    }),
    linkedRuns,
  };
}

// ---------- Reassessment ----------

/** Runs the EXISTING Compliance Validation for the certificate's product + policy, linked to the certificate. */
export async function runRenewalReassessment(certId: string) {
  const cert = await getTrackedCertificate(certId);
  const policy = policyForCertificate(cert.countryCode, cert.certType);
  if (!policy)
    throw new ValidationError(
      `Document reassessment isn't supported for ${cert.certType} (${geographyName(cert.countryCode ?? "unknown geography")}). ` +
        "Compliance Validation currently checks US FDA and EU MDR requirements only.",
    );
  const v = await runValidation(
    cert.productId,
    null, // device profile: the product's last run / stored profile (same default as the validation page)
    policy,
    null,
    null,
    null, // all documents on file for the product
    { certificateId: cert.id, purpose: "renewal-reassessment" },
  );
  return { validationId: v.id, overallStatus: v.overallStatus };
}

export type RequirementChange = "unchanged" | "changed" | "new" | "removed";

export interface RequirementDiffItem {
  kind: "regulation" | "required-document";
  key: string;
  title: string;
  change: RequirementChange;
  baselineAsOf: string | null;
  currentAsOf: string | null;
  /** Current finding for this requirement (baseline finding for removed ones). */
  findingStatus: string | null;
  requiredUpdate: string | null;
  documents: string[];
}

interface Snapshot {
  key: string;
  title: string;
  text: string;
  asOf: string | null;
}

const normText = (t: string) => t.replace(/\s+/g, " ").trim();

function snapshotOf(v: ComplianceValidation): Snapshot[] {
  const ld = v.liveData as any;
  const out: Snapshot[] = [];
  for (const s of ld?.ecfr?.sections ?? [])
    out.push({ key: String(s.citation), title: String(s.citation), text: normText(String(s.text ?? "")), asOf: s.asOf ?? null });
  for (const a of ld?.eurLex?.sections ?? [])
    out.push({
      key: String(a.citation),
      title: `${a.citation}${a.title ? ` — ${a.title}` : ""}`,
      text: normText(String(a.text ?? "")),
      asOf: a.fetchedAt ? String(a.fetchedAt).slice(0, 10) : null,
    });
  return out;
}

function findingFor(v: ComplianceValidation, key: string) {
  const sources = new Map((v.sources as any[]).map((s) => [String(s.id), s]));
  const f = (v.findings as any[]).find(
    (x) => x.citation === key || String(x.citation ?? "").startsWith(`${key} —`) || x.requirement === key,
  );
  if (!f) return { status: null, requiredUpdate: null, documents: [] as string[] };
  const documents = ((f.sourceIds ?? []) as string[])
    .map((id) => sources.get(id))
    .filter((s) => s?.kind === "product-document")
    .map((s) => parseDocTitle(String(s.title)).fileName);
  return { status: String(f.status), requiredUpdate: f.requiredUpdate ? String(f.requiredUpdate) : null, documents: [...new Set(documents)] };
}

/** Previous (baseline run) vs current (reassessment run) requirements, from the stored snapshots. */
export function diffRequirements(baseline: ComplianceValidation, current: ComplianceValidation) {
  const b = new Map(snapshotOf(baseline).map((s) => [s.key, s]));
  const c = new Map(snapshotOf(current).map((s) => [s.key, s]));
  const items: RequirementDiffItem[] = [];
  for (const [key, cur] of c) {
    const prev = b.get(key);
    const change: RequirementChange = !prev ? "new" : prev.text === cur.text ? "unchanged" : "changed";
    const f = findingFor(current, key);
    items.push({
      kind: "regulation",
      key,
      title: cur.title,
      change,
      baselineAsOf: prev?.asOf ?? null,
      currentAsOf: cur.asOf,
      findingStatus: f.status,
      requiredUpdate: f.requiredUpdate,
      documents: f.documents,
    });
  }
  for (const [key, prev] of b) {
    if (c.has(key)) continue;
    const f = findingFor(baseline, key);
    items.push({
      kind: "regulation",
      key,
      title: prev.title,
      change: "removed",
      baselineAsOf: prev.asOf,
      currentAsOf: null,
      findingStatus: f.status,
      requiredUpdate: null,
      documents: f.documents,
    });
  }

  // Required-document checklist (rules applied to the device profile in each run)
  const req = (v: ComplianceValidation) =>
    new Map((v.checklist as any[]).filter((i) => i.required).map((i) => [String(i.key), i]));
  const bReq = req(baseline);
  const cReq = req(current);
  for (const [key, i] of cReq) {
    items.push({
      kind: "required-document",
      key,
      title: String(i.label),
      change: bReq.has(key) ? "unchanged" : "new",
      baselineAsOf: null,
      currentAsOf: null,
      findingStatus: i.status === "missing" ? "Missing" : i.status === "present" ? "On file" : String(i.status),
      requiredUpdate: i.status === "missing" ? `Provide: ${i.label}.` : null,
      documents: (i.files ?? []) as string[],
    });
  }
  for (const [key, i] of bReq)
    if (!cReq.has(key))
      items.push({
        kind: "required-document",
        key,
        title: String(i.label),
        change: "removed",
        baselineAsOf: null,
        currentAsOf: null,
        findingStatus: null,
        requiredUpdate: null,
        documents: (i.files ?? []) as string[],
      });

  const errs = (v: ComplianceValidation) => ((v.liveData as any)?.errors ?? []) as string[];
  const fetchWarnings = [
    ...errs(baseline).filter((e) => /eCFR|EUR-Lex/i.test(e)).map((e) => `Baseline run: ${e}`),
    ...errs(current).filter((e) => /eCFR|EUR-Lex/i.test(e)).map((e) => `Current run: ${e}`),
  ];
  const tally = (ch: RequirementChange) => items.filter((i) => i.change === ch).length;
  return {
    items,
    counts: { unchanged: tally("unchanged"), changed: tally("changed"), new: tally("new"), removed: tally("removed") },
    fetchWarnings,
    profileChanged:
      JSON.stringify(baseline.characteristics) !== JSON.stringify(current.characteristics) ||
      baseline.deviceClass !== current.deviceClass,
  };
}

/**
 * Reassessment result for a certificate: the latest linked run (or `validationId`), its
 * analysis, and the comparison with the baseline run when one exists.
 */
export async function getRenewalReassessment(certId: string, validationId?: string | null) {
  const detail = await getCertificationDetail(certId);
  const runs = detail.linkedRuns.filter((r) => r.purpose === "renewal-reassessment");
  const id = validationId || runs[0]?.id || null;
  if (!id) return { thresholds: detail.thresholds, certification: detail.certification, validation: null, analysis: null, baseline: null, comparison: null, runs };
  const v = await getValidation(id);
  if (v.certificateId !== certId) throw new ValidationError("That validation run doesn't belong to this certificate.");
  const baseline = await findBaselineValidation({
    productId: v.productId,
    policy: v.policy,
    certificateId: certId,
    before: v.createdAt,
    excludeId: v.id,
  });
  return {
    thresholds: detail.thresholds,
    certification: detail.certification,
    validation: {
      id: v.id,
      policy: v.policy,
      deviceClass: v.deviceClass,
      overallStatus: v.overallStatus,
      status: v.status,
      createdAt: v.createdAt,
      summary: v.summary,
      regulationAsOf: (v.liveData as any)?.fetchedAt ?? null,
    },
    analysis: analyzeValidation(v),
    baseline: baseline
      ? {
          id: baseline.validation.id,
          basis: baseline.basis,
          createdAt: baseline.validation.createdAt,
          overallStatus: baseline.validation.overallStatus,
          status: baseline.validation.status,
          regulationAsOf: (baseline.validation.liveData as any)?.fetchedAt ?? null,
        }
      : null,
    comparison: baseline ? diffRequirements(baseline.validation, v) : null,
    runs,
  };
}
