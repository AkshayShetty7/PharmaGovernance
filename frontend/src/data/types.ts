export interface Source {
  id: string;
  kind:
    | "regulation"
    | "guidance"
    | "fda-record"
    | "product-document"
    | "product-data"
    | "change-document";
  title: string;
  excerpt?: string;
  url?: string;
  market?: "US" | "EU";
}

export type RiskLevel = "High" | "Medium" | "Low";

export interface ChangeRequestSummary {
  id: string;
  product: string;
  changeType: string;
  risk: RiskLevel;
  status: string;
  submitted: string;
}

export interface DataSource {
  name: string;
  connected: boolean;
}

export interface ProductInfoSection {
  key: string;
  title: string;
  body: string;
}

export interface CategoryImpact {
  name: string;
  level: RiskLevel;
  facts: { label: string; value: string }[];
}

export interface HealthAuthorityImpact {
  authority: string;
  region: string;
  impact: RiskLevel;
  action: string;
  status: "Pending" | "In progress" | "Not started" | "Complete";
}

export interface AffectedDocumentGroup {
  key: string;
  title: string;
  children: { key: string; title: string }[];
}

export interface TopRisk {
  name: string;
  severity: RiskLevel;
}

export interface ApproverRow {
  role: string;
  reviewer: string;
  status: "Approved" | "Pending" | "Rejected";
}

export interface WorkflowStep {
  step: number;
  name: string;
  status: "done" | "active" | "pending";
  date?: string;
  meta?: string;
}

export interface ChangeRequestDetail {
  id: string;
  title: string;
  changeType?: string;
  description?: string;
  targetMarkets?: string[];
  sources?: Source[];
  citedSourceIds?: string[];
  status?: string;
  /** Set when the latest re-analysis failed; the report shown is the previous one. */
  analysisError?: string | null;
  product: string;
  model: string;
  version: string;
  productLine: string;
  riskClass: string;
  markets: string;
  dataSources: DataSource[];
  productInfo: ProductInfoSection[];
  impactScore: number;
  aiConfidence: number;
  impactLevel: RiskLevel;
  analysisSummary: string;
  categoryImpacts: CategoryImpact[];
  authorities: HealthAuthorityImpact[];
  aiInsight: string;
  affectedDocuments: AffectedDocumentGroup[];
  requiredActivities: string[];
  missingDocuments: string[];
  complianceRisks: string[];
  topRisks: TopRisk[];
  immediateActions: string[];
  regulatoryActions: string[];
  effortEstimate: { task: string; owner: string; duration: string }[];
  workflow: WorkflowStep[];
  approvers: ApproverRow[];
  regulatoryDecisions?: RegulatoryDecision[];
  riskImpact?: RiskImpact;
  affectedItems?: AffectedItems;
  submittedDate: string;
  owner: string;
}

// --- Governance sections (added later — older stored reports don't have them) ---

export type YesNoUnclear = "Yes" | "No" | "Unclear";

export type SubmissionDecision =
  | "Submission required"
  | "Notification required"
  | "No submission — document to file"
  | "Needs RA review";

/** The per-market call: does this change need a new submission / notification? */
export interface RegulatoryDecision {
  authority: string;
  region: string;
  decision: SubmissionDecision;
  /** e.g. "New 510(k)", "Letter to file", "Notified body notification (MDR Annex IX 4.10)". */
  pathway: string;
  rationale: string;
  /** The decision-tree questions (FDA 510(k) change guidance / MDR significant-change) and answers. */
  decisionPath: { question: string; answer: YesNoUnclear; note: string }[];
  /** Compliance row 2 — what to document when no submission/notification is needed. (Newer reports only.) */
  ifNoSubmission?: { documentType: string; mustInclude: string[] };
  /** Compliance row 3 — work required for any change. (Newer reports only.) */
  alwaysRequired?: AlwaysRequiredItem[];
  /** Set when a server-side safety check changed the AI's verdict. */
  guardNote?: string;
}

export type RequirementStatus = "On file" | "Missing" | "Needs check";

export interface AlwaysRequiredItem {
  item: string;
  requirement: string;
  status: RequirementStatus;
  evidence: string;
}

/** ISO 14971 view of the change. Ratings come from the dossier only — never invented. */
export interface RiskImpact {
  summary: string;
  hazards: {
    id: string;
    description: string;
    currentRisk: string;
    postChangeRisk: string;
    riskControlAffected: YesNoUnclear;
    notes: string;
  }[];
  newHazards: string[];
  riskFileUpdateRequired: YesNoUnclear;
}

/** What the change touches. `verified` = found in the product's BOM / certificate records. */
export interface AffectedItems {
  bomLines: { partNumber: string; description: string; change: string; verified: boolean }[];
  documents: { name: string; type: string; action: string }[];
  certificates: { certType: string; certNumber: string; authority: string; action: string; verified: boolean }[];
}
