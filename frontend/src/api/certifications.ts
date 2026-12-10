/**
 * Client for Certification Tracking (/api/certifications), the management reports
 * (/api/reports/compliance) and the component
 * dependency view (/api/components).
 *
 * Renewal reassessment does not have its own engine: POST /certifications/:id/reassessment
 * starts the existing Compliance Validation run for the certificate's product and policy.
 */
import { ApiError, type ProductDocument } from "./client";
import type { OverallStatus, Policy, ValidationListItem } from "./compliance";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:4000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api${path}`, { credentials: "include", ...init });
  } catch {
    throw new ApiError("Can't reach the server. Check that the backend is running.", 0);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

/** Geographies a certificate can apply to (same codes as the backend's utils/countries.ts). */
export const CERT_GEOGRAPHIES: { code: string; name: string }[] = [
  { code: "US", name: "United States" },
  { code: "EU", name: "European Union" },
  { code: "UK", name: "United Kingdom" },
  { code: "CH", name: "Switzerland" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "JP", name: "Japan" },
  { code: "BR", name: "Brazil" },
  { code: "CN", name: "China" },
  { code: "IN", name: "India" },
  { code: "GLOBAL", name: "Global (QMS)" },
];
export const RENEWAL_PATHWAYS = ["Renewal", "Recertification", "Resubmission", "None"];

export type CertificationStatus =
  | "Active"
  | "Expiring Soon"
  | "Renewal Due"
  | "Recertification Due"
  | "Expired"
  | "Suspended"
  | "Withdrawn";

export type Readiness = "Ready" | "Review needed" | "Not ready" | "Not assessed" | "Not supported";

export interface Thresholds {
  expiringSoonDays: number;
  renewalDueDays: number;
}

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
  renewalRequirement: string;
  policy: Policy | null;
  reassessmentSupported: boolean;
  latestValidation: ValidationRef | null;
  latestReassessment: ValidationRef | null;
  readiness: Readiness;
  nextAction: string;
}

export type DocumentReviewCycle = "Quarterly" | "Annual" | "Biennial" | "On change";

export type DocumentReviewStatus =
  | "Overdue"
  | "Review needed"
  | "Due soon"
  | "Current"
  | "Review on change"
  | "No review date";

/** Review status of one product document (backend: services/documentReviewService.ts). */
export interface DocumentReviewRow {
  id: string;
  productId: string;
  docType: string;
  fileName: string;
  uploadedOn: string;
  cycle: DocumentReviewCycle;
  cycleSource: "recorded" | "document" | "default";
  cycleEvidence: string | null;
  lastReviewedOn: string | null;
  lastReviewedSource: "manual" | "document" | "assumed" | null;
  lastReviewedEvidence: string | null;
  dueOn: string | null;
  daysToDue: number | null;
  status: DocumentReviewStatus;
  standardsIssues: { standard: string; cited: string; expected: string }[];
  note: string | null;
}

export interface DocumentReviewSummary {
  total: number;
  overdue: number;
  reviewNeeded: number;
  dueSoon: number;
  noReviewDate: number;
  current: number;
  onChange: number;
  assumedDates: number;
}

export interface CertificationTracking {
  thresholds: Thresholds;
  /** Document review rows keyed by product id. */
  documents: Record<string, DocumentReviewRow[]>;
  documentSummary: DocumentReviewSummary | null;
  documentStandardsDisclaimer: string | null;
  documentReviewError: string | null;
  summary: {
    totalRegisteredProducts: number;
    activeCertifications: number;
    expiringSoon: number;
    expired: number;
    renewalsDue: number;
    countriesCovered: number;
    totalCertifications: number;
  };
  rows: CertificationRow[];
  upcomingIds: string[];
  filterOptions: {
    products: string[];
    geographies: { code: string; name: string }[];
    authorities: string[];
    statuses: CertificationStatus[];
    pathways: string[];
  };
}

export interface CertificationDetail {
  thresholds: Thresholds;
  certification: CertificationRow;
  notes: string | null;
  product: {
    id: string;
    name: string;
    model: string;
    version: string;
    productLine: string;
    riskClass: string;
    markets: string;
    fdaProductCode?: string | null;
    fdaSubmissionNumbers?: string | null;
    udiDi?: string | null;
  };
  documents: ProductDocument[];
  history: {
    id: string;
    certType: string;
    certNumber: string | null;
    authority: string | null;
    issuedOn: string | null;
    expiresOn: string | null;
    status: CertificationStatus;
  }[];
  linkedRuns: ValidationListItem[];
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

export interface DocumentUpdate {
  fileName: string;
  docType: string;
  items: {
    findingId: string;
    requirement: string;
    citation: string;
    status: string;
    requiredUpdate: string;
    excerpt: string | null;
  }[];
}

export interface ValidationAnalysis {
  counts: { requirementsEvaluated: number; met: number; partial: number; notMet: number; notAssessable: number };
  compliant: AnalysisFinding[];
  nonCompliant: AnalysisFinding[];
  partiallyCompliant: AnalysisFinding[];
  notAssessable: AnalysisFinding[];
  missingDocuments: { key: string; label: string; basis: string }[];
  documentsRequiringUpdate: DocumentUpdate[];
  gapsWithoutDocument: AnalysisFinding[];
  outdatedStandards: { standard: string; expected: string; cited: string[]; files: string[] }[];
  recommendedActions: string[];
}

export type RequirementChange = "unchanged" | "changed" | "new" | "removed";

export interface RequirementDiffItem {
  kind: "regulation" | "required-document";
  key: string;
  title: string;
  change: RequirementChange;
  baselineAsOf: string | null;
  currentAsOf: string | null;
  findingStatus: string | null;
  requiredUpdate: string | null;
  documents: string[];
}

export interface Reassessment {
  thresholds: Thresholds;
  certification: CertificationRow;
  validation: {
    id: string;
    policy: Policy;
    deviceClass: string | null;
    overallStatus: OverallStatus;
    status: "Draft" | "Saved";
    createdAt: string;
    summary: Record<string, unknown>;
    regulationAsOf: string | null;
  } | null;
  analysis: ValidationAnalysis | null;
  baseline: {
    id: string;
    basis: "linked-to-certificate" | "latest-saved" | "latest-run";
    createdAt: string;
    overallStatus: OverallStatus;
    status: "Draft" | "Saved";
    regulationAsOf: string | null;
  } | null;
  comparison: {
    items: RequirementDiffItem[];
    counts: Record<RequirementChange, number>;
    fetchWarnings: string[];
    profileChanged: boolean;
  } | null;
  runs: ValidationListItem[];
}

export interface CertRef {
  id: string;
  productName: string;
  geography: string;
  certType: string;
  expiresOn: string | null;
  daysRemaining: number | null;
  status: CertificationStatus;
  complianceStatus: OverallStatus | null;
  documentsRequiringUpdate: number;
  validationId: string | null;
}

export interface StatusCounts {
  label: string;
  Compliant: number;
  "Gaps found": number;
  "Needs review": number;
}

export interface TopGap {
  kind: "Requirement" | "Missing document";
  label: string;
  area: string;
  citation: string;
  count: number;
  notMet: number;
  partial: number;
  products: string[];
}

export interface TrendMonth {
  month: string;
  runs: number;
  Compliant: number;
  "Gaps found": number;
  "Needs review": number;
  requirementsMetPct: number | null;
}

export interface ComplianceReportData {
  /** Most common gaps across the latest run per product + policy (top 10). */
  topGaps?: TopGap[];
  /** All runs per month, last 12 months. */
  trend?: TrendMonth[];
  summary: {
    productsAssessed: number;
    assessments: number;
    compliant: number;
    gapsFound: number;
    needsReview: number;
    assessmentsPending: number;
    documentsRequiringUpdate: number;
  };
  byStatus: { label: OverallStatus; value: number }[];
  byGeography: StatusCounts[];
  byAuthority: StatusCounts[];
  rows: {
    validationId: string;
    productId: string;
    productName: string;
    policy: Policy;
    countryCode: string;
    geography: string;
    authority: string;
    certifications: { id: string; label: string; status: CertificationStatus }[];
    validationDate: string;
    runStatus: "Draft" | "Saved";
    purpose: string;
    requirementsEvaluated: number;
    compliant: number;
    partiallyCompliant: number;
    nonCompliant: number;
    notAssessable: number;
    documentsRequiringChanges: number;
    missingDocuments: number;
    overallStatus: OverallStatus;
  }[];
  pending: { productId: string; productName: string; geography: string }[];
  remediation: CertRef[];
  upcomingWithGaps: CertRef[];
}

export interface ComponentListItem {
  partNumber: string;
  description: string | null;
  supplier: string | null;
  productCount: number;
  products: string[];
}

export interface ComponentImpact {
  component: { partNumber: string; description: string | null; supplier: string | null };
  products: {
    productId: string;
    name: string;
    model: string | null;
    productLine: string | null;
    bomLines: { partNumber: string; description: string | null; supplier: string | null }[];
    skusAffected: number;
    skusTotal: number;
    countries: string[];
    registrations: number;
    documents: { documentId: string; fileName: string; docType: string; excerpt: string }[];
    certifications: {
      id: string;
      geography: string;
      countryCode: string;
      certType: string;
      expiresOn: string | null;
      daysRemaining: number | null;
      status: CertificationStatus;
      complianceStatus: OverallStatus | null;
      validationId: string | null;
      readiness: Readiness;
    }[];
  }[];
  totals: { products: number; skus: number; countries: number; documents: number; certifications: number };
  source: "bom";
}

export const certificationApi = {
  tracking: () => request<CertificationTracking>("/certifications"),
  detail: (certId: string) => request<CertificationDetail>(`/certifications/${certId}`),
  reassessment: (certId: string, validationId?: string | null) =>
    request<Reassessment>(
      `/certifications/${certId}/reassessment${validationId ? `?validationId=${encodeURIComponent(validationId)}` : ""}`,
    ),
  /** Runs the existing Compliance Validation for this certificate (can take a minute). */
  runReassessment: (certId: string) =>
    request<{ validationId: string; overallStatus: OverallStatus }>(`/certifications/${certId}/reassessment`, {
      method: "POST",
    }),
  /** Records a document review (date, optional cycle and note). */
  recordDocumentReview: (
    productId: string,
    documentId: string,
    body: { lastReviewedOn?: string | null; reviewCycle?: DocumentReviewCycle | null; reviewNote?: string | null },
  ) =>
    request<ProductDocument>(`/products/${productId}/documents/${documentId}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  complianceReport: () => request<ComplianceReportData>("/reports/compliance"),
  components: (q?: string) =>
    request<ComponentListItem[]>(`/components${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  componentImpact: (partNumber: string) =>
    request<ComponentImpact>(`/components/${encodeURIComponent(partNumber)}/impact`),
};

export function formatDays(days: number | null): string {
  if (days === null) return "No expiry";
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} overdue`;
  return `${days} day${days === 1 ? "" : "s"}`;
}
