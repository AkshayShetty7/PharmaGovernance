/**
 * Client for the Compliance Validation module (/api/compliance/*).
 * Product details, documents and certificates are uploaded through the existing
 * product endpoints in client.ts (api.updateProduct, uploadProductDocuments, addCertificate).
 */
import { ApiError, type ProductCertificate, type ProductDocument } from "./client";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:4000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/compliance${path}`, { credentials: "include", ...init });
  } catch {
    throw new ApiError("Can't reach the server. Check that the backend is running.", 0);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export type Characteristics = Record<string, boolean>;
export type Policy = "US-FDA" | "EU-MDR";
export type OverallStatus = "Compliant" | "Gaps found" | "Needs review";
export type FindingStatus = "Met" | "Partially met" | "Not met" | "Not assessable";

export interface RuleMeta {
  key: string;
  label: string;
  docTypes: string[];
  certTypes: string[];
  /** RegExp source used to suggest a document type from a file name. */
  keywords: string;
}

export interface ComplianceMeta {
  policies: { value: Policy; label: string; classes: string[] }[];
  docTypes: string[];
  certTypes: string[];
  characteristics: { key: string; label: string; default: boolean }[];
  rules: Record<Policy, RuleMeta[]>;
  sources: Record<Policy, { live: string[]; local: string[] }> & { standards: string };
}

export interface ChecklistItem {
  key: string;
  label: string;
  basis: string;
  required: boolean;
  status: "present" | "missing" | "not-applicable";
  files: string[];
  matchedBy: "document-type" | "certificate" | "file-name" | "product-field" | null;
}

export interface ChecklistResponse {
  policy: Policy;
  deviceClass: string;
  characteristics: Characteristics;
  checklist: ChecklistItem[];
  documents: ProductDocument[];
  certificates: ProductCertificate[];
}

export interface Finding {
  id: string;
  area: string;
  requirement: string;
  citation: string;
  status: FindingStatus;
  rationale: string;
  requiredUpdate: string;
  sourceIds: string[];
  verified: boolean;
  origin: "rule" | "live-check" | "ai";
}

export interface StandardCheck {
  standard: string;
  expected: string;
  cited: string[];
  status: "current" | "outdated" | "not-cited";
  files: string[];
}

export interface CitationSource {
  id: string;
  kind: string;
  title: string;
  excerpt?: string;
  url?: string;
}

export interface ValidationSummary {
  policy?: Policy;
  deviceClass?: string;
  classSource?: string;
  met?: number;
  partial?: number;
  notMet?: number;
  notAssessable?: number;
  unverified?: number;
  missingFiles?: number;
  requiredFiles?: number;
  outdatedStandards?: number;
  liveErrors?: number;
  aiError?: string | null;
  disclaimer?: string;
}

export interface ValidationListItem {
  id: string;
  productId: string;
  productName: string;
  policy: Policy;
  deviceClass: string | null;
  status: "Draft" | "Saved";
  overallStatus: OverallStatus;
  summary: ValidationSummary;
  savedBy: string | null;
  savedAt: string | null;
  createdAt: string;
  /** Set when the run was started as a renewal reassessment for a certificate. */
  certificateId?: string | null;
  purpose?: "validation" | "renewal-reassessment";
}

export interface Validation extends ValidationListItem {
  characteristics: Characteristics;
  checklist: ChecklistItem[];
  findings: Finding[];
  standards: StandardCheck[];
  sources: CitationSource[];
  liveData: {
    fetchedAt?: string;
    ecfr?: { requested: string[]; sections: { citation: string; asOf: string; url: string }[]; errors: { section: string; error: string }[] };
    openFDA?: { classification: any[]; submissions: any[]; pma: any[]; recalls: any[] };
    eurLex?: { requested: string[]; sections: { citation: string; title: string; url: string; fetchedAt: string }[]; missing: string[] };
    guidance?: { source: string; chunks: number };
    errors?: string[];
    intake?: IntakeInfo;
  };
  notes: string | null;
}

export interface IntakeDocument {
  documentId: string;
  fileName: string;
  docType: string;
  status: "added" | "already on file";
  typedBy: "ai" | "file-name" | "default";
}

export interface IntakeInfo {
  created: boolean;
  matchedBy: string | null;
  documents: IntakeDocument[];
}

export interface IntakeResult extends IntakeInfo {
  product: { id: string; name: string; model: string; riskClass: string };
  deviceClass: string | null;
  characteristics: Characteristics;
  aiError: string | null;
}

export interface ComplianceProduct {
  id: string;
  name: string;
  model: string;
  riskClass: string;
  fdaProductCode: string | null;
  latest: ValidationListItem | null;
}

export const complianceApi = {
  meta: () => request<ComplianceMeta>("/meta"),
  products: () => request<ComplianceProduct[]>("/products"),
  checklist: (productId: string, characteristics: Characteristics | null, policy: Policy, deviceClass: string | null) =>
    request<ChecklistResponse>(`/products/${productId}/checklist`, post({ characteristics, policy, deviceClass })),
  /** documentIds: validate only these documents (the ones submitted in this run). */
  run: (productId: string, characteristics: Characteristics, policy: Policy, deviceClass: string | null, intake?: IntakeInfo | null, documentIds?: string[] | null) =>
    request<Validation>(`/products/${productId}/validations`, post({ characteristics, policy, deviceClass, intake: intake ?? null, documentIds: documentIds ?? null })),
  /** Composer input: text and/or up to 10 files per call. Later batches pass the productId from the first. */
  intake: (input: { policy: Policy; text: string; files: File[]; productId?: string | null; deviceClass?: string | null }) => {
    const form = new FormData();
    form.append("policy", input.policy);
    form.append("text", input.text);
    if (input.productId) form.append("productId", input.productId);
    if (input.deviceClass) form.append("deviceClass", input.deviceClass);
    input.files.forEach((f) => form.append("files", f, f.name));
    return request<IntakeResult>("/intake", { method: "POST", body: form });
  },
  productHistory: (productId: string) => request<ValidationListItem[]>(`/products/${productId}/validations`),
  allValidations: (savedOnly = false) => request<ValidationListItem[]>(`/validations${savedOnly ? "?saved=true" : ""}`),
  get: (validationId: string) => request<Validation>(`/validations/${validationId}`),
  save: (validationId: string, savedBy: string, notes?: string) =>
    request<Validation>(`/validations/${validationId}/save`, post({ savedBy, notes: notes || null })),
  discard: (validationId: string) => request<void>(`/validations/${validationId}`, { method: "DELETE" }),
};

export const overallColor: Record<OverallStatus, "green" | "red" | "amber"> = {
  Compliant: "green",
  "Gaps found": "red",
  "Needs review": "amber",
};

export const POLICY_SHORT: Record<Policy, string> = { "US-FDA": "US FDA", "EU-MDR": "EU MDR" };
