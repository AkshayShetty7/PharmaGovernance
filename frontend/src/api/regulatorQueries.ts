/**
 * Client for Regulator Queries (/api/regulator-queries/*).
 * Respond: upload / paste the regulator's letter → questions → AI-drafted answers.
 * Prepare: AI-predicted questions for a device → AI-drafted answers.
 */
import { ApiError } from "./client";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:4000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/regulator-queries${path}`, { credentials: "include", ...init });
  } catch {
    throw new ApiError("Can't reach the server. Check that the backend is running.", 0);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export type QueryMode = "respond" | "prepare";
export type QueryMarket = "US" | "EU";
export type ClockStatus = "Overdue" | "Due soon" | "On track" | "No due date";

export interface AnswerCitation {
  n: number;
  kind: "product-document" | "guidance";
  documentId: string | null;
  fileName: string;
  docType: string | null;
  excerpt: string;
  score: number;
}

export interface QueryItem {
  id: string;
  n: number;
  question: string;
  topic: string | null;
  origin: "regulator" | "ai-predicted" | "manual";
  rationale: string | null;
  answer: string | null;
  answerOrigin: "ai-generated" | "edited" | null;
  /** The AI's original draft, kept after a person edits the answer (may be missing on older records). */
  aiAnswer?: string | null;
  aiConfidence?: number | null;
  selfConfidence: number | null;
  grounding: number | null;
  confidence: number | null;
  citations: AnswerCitation[];
  reviewed: boolean;
  reviewedAt: string | null;
  answeredAt: string | null;
}

export interface RegulatorQuery {
  id: string;
  displayId: string;
  productId: string;
  productName: string;
  mode: QueryMode;
  market: QueryMarket;
  authority: string;
  title: string;
  regulatorReference: string | null;
  receivedOn: string | null;
  dueOn: string | null;
  sourceFileName: string | null;
  sourceText: string | null;
  items: QueryItem[];
  status: "Draft" | "Saved";
  savedBy: string | null;
  savedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  clock: { status: ClockStatus; daysLeft: number | null };
  counts: { questions: number; answered: number; needsReview: number; reviewed: number };
  confidenceGate: number;
  productDocumentCount?: number;
}

export const QUESTION_FILE_TYPES = [".pdf", ".docx", ".txt"];

export const clockColor: Record<ClockStatus, "red" | "amber" | "green" | "gray"> = {
  Overdue: "red",
  "Due soon": "amber",
  "On track": "green",
  "No due date": "gray",
};

export const regulatorQueryApi = {
  list: (savedOnly: boolean, mode?: QueryMode) =>
    request<RegulatorQuery[]>(`?saved=${savedOnly}${mode ? `&mode=${mode}` : ""}`),
  get: (id: string) => request<RegulatorQuery>(`/${id}`),

  createFromLetter: (input: {
    productId: string;
    market: QueryMarket;
    text: string;
    file: File | null;
    regulatorReference: string;
    receivedOn: string;
    dueOn: string;
  }) => {
    const form = new FormData();
    form.append("productId", input.productId);
    form.append("market", input.market);
    form.append("text", input.text);
    form.append("regulatorReference", input.regulatorReference);
    form.append("receivedOn", input.receivedOn);
    form.append("dueOn", input.dueOn);
    if (input.file) form.append("file", input.file);
    return request<RegulatorQuery>("/letter", { method: "POST", body: form });
  },
  predict: (productId: string, market: QueryMarket, count: number) =>
    request<RegulatorQuery>("/predict", json("POST", { productId, market, count })),

  generateAnswers: (id: string, itemIds?: string[]) =>
    request<RegulatorQuery>(`/${id}/answers`, json("POST", itemIds ? { itemIds } : {})),
  addQuestion: (id: string, question: string) => request<RegulatorQuery>(`/${id}/items`, json("POST", { question })),
  editItem: (id: string, itemId: string, patch: { question?: string; answer?: string; reviewed?: boolean }) =>
    request<RegulatorQuery>(`/${id}/items/${itemId}`, json("PATCH", patch)),
  removeItem: (id: string, itemId: string) => request<RegulatorQuery>(`/${id}/items/${itemId}`, { method: "DELETE" }),
  updateDetails: (id: string, patch: { regulatorReference?: string | null; receivedOn?: string | null; dueOn?: string | null }) =>
    request<RegulatorQuery>(`/${id}`, json("PATCH", patch)),
  save: (id: string, savedBy: string, notes: string) =>
    request<RegulatorQuery>(`/${id}/save`, json("POST", { savedBy, notes: notes || null })),
  remove: (id: string) => request<void>(`/${id}`, { method: "DELETE" }),
};
