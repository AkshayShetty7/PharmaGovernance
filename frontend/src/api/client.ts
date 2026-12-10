/**
 * Minimal backend client. Set VITE_API_BASE_URL in frontend/.env when the API
 * isn't on http://localhost:4000 (e.g. VITE_API_BASE_URL=https://api.example.com).
 */
import type { ChangeRequestDetail, ChangeRequestSummary } from "../data/types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api${path}`, { credentials: "include", ...init });
  } catch {
    throw new ApiError("Can't reach the server. Check that the backend is running.", 0);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

export interface ApiProduct {
  id: string;
  name: string;
  model: string;
  version: string;
  productLine: string;
  riskClass: string;
  markets: string;
  openChanges?: number;
  /** Documents indexed for this device from the Regulatory Responses page. */
  indexedDocuments?: number;
}

export interface LabelValue {
  label: string;
  value: number;
}

export interface DashboardData {
  stats: {
    totalRequests: { value: number; delta: string };
    pendingReview: { value: number; sub: string };
    highRisk: { value: number; sub: string };
    regulatoryReviews: { value: number; sub: string };
    recentlyApproved: { value: number; sub: string };
  };
  byProductLine: LabelValue[];
  byStatus: LabelValue[];
  byRisk: LabelValue[];
  byAuthority: { authority: string; region: string; high: number; medium: number; low: number }[];
}

export interface ChangeAttachment {
  id: string;
  fileName: string;
  fileKind: string;
  sizeBytes: number;
  fileHash: string;
  textTruncated: boolean;
  createdAt: string;
}

/** The change is saved and its AI assessment runs in the background (HTTP 202). */
export interface SubmitChangeResult {
  changeId: string;
  status: string;
  detail: { id: string; title: string };
}

/** A regulator document (510(k)/PMA draft for FDA, notification for the EU notified body). */
export interface SubmissionState {
  market: "US" | "EU";
  authority: string;
  docType: string;
  title: string;
  content: string | null;
  versions: { version: number; origin: "ai-generated" | "written" | "uploaded" | "edited"; savedAt: string; fileName?: string | null }[];
  submitted: { reference: string; submittedOn: string; submittedBy: string; draftVersion: number | null; recordedAt: string } | null;
}

export interface AnalysisStatus {
  id: string;
  status: string;
  /** True while the AI assessment is queued or running. */
  analysing: boolean;
  /** Error from the latest failed assessment, if any. */
  error: string | null;
  hasReport: boolean;
}

export interface ProductInput {
  name: string;
  model?: string;
  version?: string;
  productLine?: string;
  riskClass?: string;
  markets?: string;
  currentSpec?: string | null;
  currentClassification?: string | null;
  fdaProductCode?: string | null;
  fdaSubmissionNumbers?: string | null;
  udiDi?: string | null;
}

export type ProductDetail = ApiProduct & Omit<ProductInput, "name">;

export interface BomItem {
  id: string;
  lineNo: number;
  partNumber: string | null;
  description: string | null;
  manufacturer: string | null;
  supplier: string | null;
  material: string | null;
  quantity: string | null;
  unit: string | null;
  rohs: string | null;
  reach: string | null;
  extra: Record<string, string>;
  sourceFile: string;
  importedAt: string;
}

export interface ProductCertificate {
  id: string;
  certType: string;
  /** US, EU, UK, … or GLOBAL (QMS). null = not a market registration (not tracked). */
  countryCode?: string | null;
  renewalPathway?: "Renewal" | "Recertification" | "Resubmission" | "None" | null;
  authority: string | null;
  certNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  status: string;
  notes: string | null;
  fileName: string | null;
  source: string;
  createdAt: string;
}

export interface ProductDocument {
  id: string;
  docType: string;
  fileName: string;
  fileKind: string;
  sizeBytes: number;
  textTruncated: boolean;
  chunkCount: number;
  createdAt: string;
}

export interface ProductDossier {
  product: ProductDetail;
  bom: BomItem[];
  certificates: ProductCertificate[];
  documents: ProductDocument[];
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export interface ProductDetection {
  product: { id: string; name: string; model: string; markets: string; evidence: string[] } | null;
  matchedBy: "model" | "part-number" | "name" | "semantic" | null;
  candidates: { id: string; name: string; model: string }[];
}

// --- Change search + country plan ---

export interface ChangeSearchFilters {
  q?: string;
  productLine?: string;
  owner?: string;
  status?: string;
  risk?: string;
  country?: string;
  impact?: string;
  from?: string;
  to?: string;
}

export interface CountryImpactChip {
  country: string;
  impact: string;
  status: string;
}

export interface ChangeSearchResult {
  total: number;
  results: {
    id: string;
    product: string;
    model: string | null;
    productLine: string | null;
    changeType: string;
    risk: string;
    status: string;
    owner: string | null;
    /** PLM change notice number (e.g. ECN-2026-0142) when the change came from PLM. */
    plmRef: string | null;
    submitted: string;
    countries: CountryImpactChip[];
  }[];
  options: {
    productLines: string[];
    owners: string[];
    statuses: string[];
    countries: { code: string; name: string; authority: string }[];
    impacts: string[];
  };
}

export interface RaAction {
  id: string;
  title: string;
  actionType: string | null;
  owner: string | null;
  dueDate: string | null;
  status: string;
  notes: string | null;
  source: "ai" | "manual";
}

export interface CountryAssessment {
  id: string;
  country: string;
  countryName: string;
  authority: string;
  aiAssessed: boolean;
  liveSource: "openfda" | "health-canada" | null;
  impact: string;
  impactSource: "ai" | "manual" | "none" | "rules";
  assessmentLevel: string | null;
  pathway: string | null;
  rationale: string | null;
  status: string;
  notes: string | null;
  timeline: {
    plannedStart: string | null;
    prepDays: number | null;
    haApprovalDays: number | null;
    effectiveHaApprovalDays: number | null;
    haApprovalDaysSource: string | null;
    plannedSubmission: string | null;
    expectedApproval: string | null;
    needsHaReview: boolean;
  };
  actions: RaAction[];
  updatedAt: string;
}

interface Live<T> {
  data: T | null;
  error?: string;
  note?: string;
}

export interface ScaleSummary {
  hasSkus: boolean;
  skusTotal: number;
  skusAffected: number;
  skusExcluded: number;
  matchSource: "part-match" | "whole-product" | null;
  matchedParts: string[];
  countries: number;
  registrations: number;
  byImpact: Record<string, number>;
  perCountry: Record<string, { registrations: number; refs: string[] }>;
  groups: { group: string; perCountry: Record<string, number> }[];
  lastAssessed: { at: string; durationMs: number; method: string } | null;
  scopeChangedSinceAssessment: boolean;
}

export interface ChangeSku {
  skuId: string;
  skuCode: string;
  name: string;
  group: string | null;
  matchSource: string;
  matchedParts: string[];
  excluded: boolean;
  countries: string[];
}

/** Progress line: changed part(s) → SKUs → countries → registrations. */
export interface SkuScopeSummary {
  skusTotal: number;
  skusAffected: number;
  matchedParts: string[];
  matchSource: string | null;
  countries: number;
  registrations: number;
}

export interface SkuScope {
  hasSkus: boolean;
  skusTotal: number;
  skusAffected: number;
  skusExcluded: number;
  matchSource: "part-match" | "whole-product" | null;
  changedParts: { partNumber: string; description: string | null }[];
  registrations: number;
  countries: { code: string; name: string; authority: string; registrations: number; impact: string }[];
  skus: { skuCode: string; name: string; group: string | null; matchedParts: string[]; countries: string[] }[];
}

/** Component dependency: another product that uses the changed part. */
export interface SharedProduct {
  productId: string;
  name: string;
  model: string | null;
  match: "same-part" | "possible";
  parts: { partNumber: string; description: string | null; supplier: string | null; matchesChanged: string }[];
  skusAffected: number;
  skusTotal: number;
  countries: string[];
  registrations: number;
  documents: { documentId: string; fileName: string; docType: string; excerpt: string }[];
  linkedChange: { id: string; status: string } | null;
}

export interface SharedComponentImpact {
  changeId: string;
  changeType: string;
  changedParts: { partNumber: string; description: string | null; supplier: string | null }[];
  reason: "ok" | "no-part" | "not-shared";
  products: SharedProduct[];
  totals: { products: number; skus: number; countries: number; documents: number };
  docTypesToReview: string[];
  source: "bom";
}

export interface ChangeLinks {
  parent: { id: string; product: string; status: string; parts: string[] } | null;
  children: { id: string; product: string; status: string; parts: string[] }[];
}

export interface RelatedEffects {
  effects: { partNumber: string | null; description: string | null; area: string; reason: string }[];
  note: string;
}

export type ApprovalDocStatus = "not-started" | "draft" | "submitted" | "out-of-date" | "queued" | "running" | "failed";

/** Documents to send for approval for one change (per country + supporting documents). */
export interface ApprovalPackage {
  changeId: string;
  changeType: string;
  ready: boolean;
  summary: { submissions: number; submitted: number; authorities: number; supporting: number };
  submissions: {
    country: string;
    countryName: string;
    authority: string;
    impact: string;
    pathway: string | null;
    registrations: number;
    document: { title: string; status: ApprovalDocStatus; where: "regulatory-impact" | "country-plan"; reference: string | null };
    actions: { title: string; type: string | null; status: string; dueDate: string | null }[];
  }[];
  supporting: { type: string; code: string; title: string; reason: string | null; status: ApprovalDocStatus }[];
  /** The 12 generated document types, grouped: needs approval / update internally / not needed. */
  documents: {
    type: string;
    code: string;
    title: string;
    group: "approval" | "internal" | "not-needed";
    status: ApprovalDocStatus;
    authorities: string[];
    countries: string[];
    skus: number;
    reason: string | null;
  }[];
  documentCounts: { total: number; approval: number; internal: number; notNeeded: number };
  /** Every affected SKU with the documents (of those needing approval) that cover it. */
  skus: {
    skuCode: string;
    name: string;
    countries: string[];
    authorities: string[];
    documents: { code: string; type: string; title: string; status: ApprovalDocStatus; countries: string[] }[];
    note: string | null;
  }[];
  reviewDocs: string[];
  internalOnly: { country: string; authority: string }[];
  noImpact: string[];
  notDecided: { country: string; authority: string }[];
}

export interface ProductSkus {
  total: number;
  fromVariantList: boolean;
  registrations: number;
  perCountry: { code: string; name: string; count: number }[];
  groups: Record<string, number>;
  skus: { id: string; skuCode: string; name: string; group: string | null; attributes: Record<string, string>; parts: string[]; source: string; countries: string[] }[];
}

export interface CountryPlan {
  changeId: string;
  product: { id: string; name: string; model: string | null; fdaProductCode: string | null };
  scale: ScaleSummary;
  countries: (CountryAssessment & {
    registrations: number | null;
    registrationRefs: string[];
    registrationLabel: string;
    guidance: string | null;
  })[];
  live: {
    us: Live<{
      productCode: string;
      medianDays: number;
      minDays: number;
      maxDays: number;
      sampleSize: number;
      from: string;
      to: string;
      url: string;
      fetchedAt: string;
    }>;
    ca: Live<{
      query: string;
      total: number;
      commonRiskClass: string | null;
      licences: { licenceNo: number | string; name: string; riskClass: number | string | null; firstIssued: string | null; licenceType: string | null }[];
      url: string;
      fetchedAt: string;
    }>;
  };
  options: { impacts: string[] };
}

export type CountryPatch = Partial<{
  impact: string;
  resetToAi: boolean;
  assessmentLevel: string | null;
  rationale: string | null;
  status: string;
  plannedStart: string | null;
  prepDays: number | null;
  haApprovalDays: number | null;
  notes: string | null;
}>;

export type RaActionInput = Partial<Omit<RaAction, "id" | "source">>;

// --- PLM intake + end-to-end flow ---

export type PlmNoticeStatus =
  | "New"
  | "Needs product"
  | "Starting"
  | "Assessing"
  | "Assessed"
  | "Assessment failed"
  | "Intake failed";

export interface PlmNotice {
  id: string;
  source: string;
  sourceLabel: string;
  externalId: string;
  title: string;
  description: string;
  reason: string | null;
  category: string | null;
  plmState: string | null;
  requestedBy: string | null;
  needDate: string | null;
  affectedItems: { partNumber: string; name?: string | null; fromRevision?: string | null; toRevision?: string | null; change?: string | null }[];
  receivedAt: string;
  product: { id: string; name: string; model: string | null } | null;
  productMatch: { matchedBy?: string | null; evidence?: string[]; candidates?: { id: string; name: string; model: string }[] } | null;
  status: PlmNoticeStatus;
  error: string | null;
  change: { id: string; status: string | null } | null;
}

export interface PlmSettings {
  autoAssess: boolean;
  connector: string;
}

export interface FlowStep {
  key: string;
  label: string;
  /** active = system working now (AI running); waiting = waiting for people; pending = earlier step not done. */
  status: "done" | "active" | "waiting" | "pending" | "failed" | "skipped";
  detail: string;
  path: string;
}

// --- Point 3: generated documents + shared content blocks ---

export interface GeneratedDocSummary {
  type: string;
  code: string;
  title: string;
  group: "Clinical evaluation" | "Technical documentation" | "Risk management" | "Post-market";
  regulation: string;
  purpose: string;
  /** recommended = this change probably needs it; optional = applies, not needed for this change; not-applicable = not required for this device. */
  level: DocLevel;
  levelReason: string | null;
  recommendedReason: string | null;
  sections: { heading: string; source: "shared" | "ai" }[];
  sharedBlocks: string[];
  status: "not-generated" | "queued" | "generating" | "draft" | "failed";
  error: string | null;
  latestVersion: number | null;
  versions: { version: number; origin: "ai-generated" | "edited"; createdAt: string }[];
  outOfDate: boolean;
  staleReasons: string[];
}

export type DocLevel = "recommended" | "optional" | "not-applicable";
export type DocStatus = "not-generated" | "queued" | "generating" | "draft" | "failed";

export interface DocumentsOverview {
  templates: { type: string; code: string; title: string; group: string }[];
  products: {
    id: string;
    name: string;
    model: string | null;
    productLine: string | null;
    riskClass: string | null;
    markets: string | null;
    /** Latest assessed change — the documents are built from it. */
    change: { id: string; changeType: string | null; createdAt: string | null } | null;
    ready: boolean;
    notReadyReason: string | null;
    documents: {
      type: string;
      code: string;
      title: string;
      level: DocLevel;
      levelReason: string | null;
      status: DocStatus;
      latestVersion: number | null;
      outOfDate: boolean;
      error: string | null;
    }[];
  }[];
}

export interface GeneratedDocList {
  changeId: string;
  ready: boolean;
  notReadyReason: string | null;
  documents: GeneratedDocSummary[];
}

export interface GeneratedDoc {
  type: string;
  code: string;
  title: string;
  version: number;
  origin: "ai-generated" | "edited";
  createdAt: string;
  content: string;
}

export interface ContentBlockView {
  key: string;
  title: string;
  scope: "product" | "change" | "live";
  content: string;
  source: string;
  editable: boolean;
  hash: string;
}

const cr = (id: string) => `/change-requests/${encodeURIComponent(id)}`;

export const api = {
  listGeneratedDocs: (id: string) => request<GeneratedDocList>(`${cr(id)}/generated-documents`),
  generateDocs: (id: string, types: string[], confirmNotApplicable = false) =>
    request<GeneratedDocList>(`${cr(id)}/generated-documents/generate`, json("POST", { types, confirmNotApplicable })),
  getDocumentsOverview: () => request<DocumentsOverview>("/documents/overview"),
  generateDocsBulk: (items: { changeId: string; types: string[] }[], confirmNotApplicable = false) =>
    request<{ results: { changeId: string; queued: number; error: string | null }[]; overview: DocumentsOverview }>(
      "/documents/generate",
      json("POST", { items, confirmNotApplicable }),
    ),
  getGeneratedDoc: (id: string, type: string, version?: number) =>
    request<GeneratedDoc>(`${cr(id)}/generated-documents/${type}${version ? `?version=${version}` : ""}`),
  saveGeneratedDoc: (id: string, type: string, content: string) =>
    request<GeneratedDoc>(`${cr(id)}/generated-documents/${type}`, json("POST", { content })),
  getContentBlocks: (productId: string, extract = false) =>
    request<{ blocks: ContentBlockView[]; techFileChanged: string[] }>(`/products/${productId}/content-blocks${extract ? "?extract=1" : ""}`),
  saveContentBlock: (productId: string, key: string, content: string) =>
    request<{ blocks: ContentBlockView[]; techFileChanged: string[] }>(`/products/${productId}/content-blocks/${key}`, json("PUT", { content })),
  resetContentBlock: (productId: string, key: string) =>
    request<{ blocks: ContentBlockView[]; techFileChanged: string[] }>(`/products/${productId}/content-blocks/${key}`, { method: "DELETE" }),

  listPlmNotices: () => request<PlmNotice[]>("/plm/change-notices"),
  pullPlmNotices: () =>
    request<{ source: string; fetched: number; added: number; notices: PlmNotice[] }>("/plm/pull", { method: "POST" }),
  startPlmAssessment: (noticeId: string, productId?: string) =>
    request<PlmNotice>(`/plm/change-notices/${noticeId}/assess`, json("POST", { productId: productId ?? "" })),
  getPlmSettings: () => request<PlmSettings>("/plm/settings"),
  updatePlmSettings: (autoAssess: boolean) => request<PlmSettings>("/plm/settings", json("PATCH", { autoAssess })),
  getChangeFlow: (id: string) => request<{ changeId: string; steps: FlowStep[]; scope: SkuScopeSummary | null }>(`${cr(id)}/flow`),
  getSkuScope: (id: string) => request<SkuScope>(`${cr(id)}/sku-scope`),
  getSharedParts: (id: string) => request<SharedComponentImpact>(`${cr(id)}/shared-parts`),
  getChangeLinks: (id: string) => request<ChangeLinks>(`${cr(id)}/links`),
  getApprovalDocuments: (id: string) => request<ApprovalPackage>(`${cr(id)}/approval-documents`),
  createLinkedChanges: (id: string, productIds: string[]) =>
    request<{ created: { productId: string; changeId: string; product: string }[]; skipped: { productId: string; reason: string }[] }>(
      `${cr(id)}/linked-changes`,
      json("POST", { productIds }),
    ),
  suggestRelatedEffects: (id: string) => request<RelatedEffects>(`${cr(id)}/related-effects`, { method: "POST" }),

  searchChangeRequests: (f: ChangeSearchFilters) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
    return request<ChangeSearchResult>(`/change-requests/search${qs ? `?${qs}` : ""}`);
  },
  getCountryPlan: (id: string) => request<CountryPlan>(`${cr(id)}/countries`),
  /** One click: re-link SKUs and assess every country (not RA-set ones) in bulk. */
  reassessAllCountries: (id: string) => request<CountryPlan>(`${cr(id)}/countries/assess-all`, { method: "POST" }),
  listChangeSkus: (id: string) => request<ChangeSku[]>(`${cr(id)}/skus`),
  setChangeSkuInScope: (id: string, skuId: string, inScope: boolean) =>
    request<ChangeSku[]>(`${cr(id)}/skus/${skuId}`, json("PATCH", { inScope })),
  getProductSkus: (productId: string) => request<ProductSkus>(`/products/${productId}/skus`),
  updateCountry: (id: string, country: string, patch: CountryPatch) =>
    request<CountryPlan>(`${cr(id)}/countries/${country}`, json("PATCH", patch)),
  /** RA shortcut: all "Not assessed" countries get the same no-filing decision (audited). */
  bulkSetNotAssessed: (id: string, impact: "No impact" | "Internal action only", rationale: string) =>
    request<CountryPlan>(`${cr(id)}/countries/bulk-not-assessed`, json("POST", { impact, rationale })),
  addCountryAction: (id: string, country: string, input: RaActionInput & { title: string }) =>
    request<CountryPlan>(`${cr(id)}/countries/${country}/actions`, json("POST", input)),
  updateCountryAction: (id: string, country: string, actionId: string, patch: RaActionInput) =>
    request<CountryPlan>(`${cr(id)}/countries/${country}/actions/${actionId}`, json("PATCH", patch)),
  deleteCountryAction: (id: string, country: string, actionId: string) =>
    request<CountryPlan>(`${cr(id)}/countries/${country}/actions/${actionId}`, { method: "DELETE" }),

  detectProduct: (text: string) => request<ProductDetection>("/change-requests/detect-product", json("POST", { text })),
  listProducts: () => request<ApiProduct[]>("/products"),
  createProduct: (input: ProductInput) => request<ProductDetail>("/products", json("POST", input)),
  updateProduct: (id: string, patch: Partial<ProductInput>) =>
    request<ProductDetail>(`/products/${id}`, json("PATCH", patch)),
  getDossier: (id: string) => request<ProductDossier>(`/products/${id}/dossier`),
  uploadBom: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request<{ imported: number; bom: BomItem[] }>(`/products/${id}/bom`, { method: "POST", body: form });
  },
  addCertificate: (id: string, fields: Record<string, string>, file?: File | null) => {
    const form = new FormData();
    Object.entries(fields).forEach(([k, v]) => form.append(k, v));
    if (file) form.append("file", file, file.name);
    return request<ProductCertificate>(`/products/${id}/certificates`, { method: "POST", body: form });
  },
  /** Tracking fields of a certificate: geography, renewal pathway, expiry, status. */
  updateCertificate: (
    id: string,
    certId: string,
    patch: { countryCode?: string | null; renewalPathway?: string | null; expiresOn?: string | null; status?: string; notes?: string | null },
  ) =>
    request<ProductCertificate>(`/products/${id}/certificates/${certId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }),
  deleteCertificate: (id: string, certId: string) =>
    request<void>(`/products/${id}/certificates/${certId}`, { method: "DELETE" }),
  uploadProductDocuments: (id: string, docType: string, files: File[]) => {
    const form = new FormData();
    form.append("docType", docType);
    files.forEach((f) => form.append("files", f, f.name));
    return request<ProductDocument[]>(`/products/${id}/documents`, { method: "POST", body: form });
  },
  deleteProductDocument: (id: string, docId: string) =>
    request<void>(`/products/${id}/documents/${docId}`, { method: "DELETE" }),
  getDashboard: () => request<DashboardData>("/dashboard"),
  listChangeRequests: () => request<ChangeRequestSummary[]>("/change-requests"),
  getChangeRequest: (id: string) => request<ChangeRequestDetail>(`/change-requests/${encodeURIComponent(id)}`),
  listChangeAttachments: (id: string) =>
    request<ChangeAttachment[]>(`/change-requests/${encodeURIComponent(id)}/attachments`),
  /** Archives the change (hidden everywhere; record + audit trail kept). */
  deleteChangeRequest: (id: string) => request<void>(`/change-requests/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** Server-Sent Events URL for live analysis progress (steps + streamed draft). */
  changeEventsUrl: (id: string) => `${API_BASE}/api/change-requests/${encodeURIComponent(id)}/events`,
  getChangeStatus: (id: string) =>
    request<AnalysisStatus>(`/change-requests/${encodeURIComponent(id)}/status`),
  /** Re-runs the AI assessment (retry after a failure, or refresh after the dossier changed). */
  reanalyseChange: (id: string, reason?: string) =>
    request<AnalysisStatus>(`/change-requests/${encodeURIComponent(id)}/reanalyse`, json("POST", { reason })),
  listSubmissions: (id: string) => request<SubmissionState[]>(`/change-requests/${encodeURIComponent(id)}/submissions`),
  /** AI drafts the regulator document (~30–60 s). */
  generateSubmission: (id: string, market: string) =>
    request<SubmissionState>(`/change-requests/${encodeURIComponent(id)}/submissions/${market}/generate`, { method: "POST" }),
  saveSubmission: (id: string, market: string, content: string, origin: "written" | "edited") =>
    request<SubmissionState>(`/change-requests/${encodeURIComponent(id)}/submissions/${market}`, json("POST", { content, origin })),
  uploadSubmission: (id: string, market: string, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request<SubmissionState>(`/change-requests/${encodeURIComponent(id)}/submissions/${market}`, { method: "POST", body: form });
  },
  recordSubmission: (id: string, market: string, body: { reference: string; submittedOn: string; submittedBy: string }) =>
    request<SubmissionState>(`/change-requests/${encodeURIComponent(id)}/submissions/${market}/record`, json("POST", body)),
  requestReview: (id: string, body: { action: "review" | "approval"; assignee?: string; note?: string }) =>
    request<{ id: string; status: string }>(`/change-requests/${encodeURIComponent(id)}/review-request`, json("POST", body)),

  /** Sends text fields + files as multipart/form-data (browser sets the boundary). */
  submitChangeRequest: (input: {
    productId: string;
    /** Omit to let the AI classify the change. */
    changeType?: string;
    changeDescription: string;
    targetMarkets: string[];
    files: File[];
  }) => {
    const form = new FormData();
    if (input.productId) form.append("productId", input.productId); // empty = auto-detect on the server
    if (input.changeType) form.append("changeType", input.changeType);
    form.append("changeDescription", input.changeDescription);
    form.append("targetMarkets", input.targetMarkets.join(","));
    input.files.forEach((f) => form.append("files", f, f.name));
    return request<SubmitChangeResult>("/change-requests", { method: "POST", body: form });
  },
};
