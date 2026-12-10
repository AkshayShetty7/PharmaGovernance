/**
 * Regulator Queries — questions a regulator asks (or is likely to ask) about a device,
 * and draft answers grounded in the device's own documents.
 *
 * Two modes:
 *  - respond: the questions come from the regulator. The person uploads / pastes the letter
 *             (FDA Additional Information request, notified-body non-conformities) and AI
 *             splits it into separate questions, keeping the regulator's wording.
 *  - prepare: AI predicts the questions a reviewer would most likely raise, from the device's
 *             documents, so gaps can be fixed before submitting. Labelled as AI-predicted.
 *
 * Answers: for each question the product documents (and regulator guidance) are searched,
 * and AI drafts an answer that cites them. What AI decides vs what code decides:
 *  - AI drafts the question list and the answer text, and gives a self-assessed confidence.
 *  - Code computes grounding (share of citations that point at real product documents),
 *    the overall confidence (0.5 × self + 0.5 × grounding), the due-date clock, and the
 *    save gate: answers below CONFIDENCE_GATE must be reviewed by a person before saving.
 *  - A person edits / confirms answers and saves the record under their name.
 *
 * Nothing is sent to FDA or a notified body from here.
 */
import { randomUUID } from "node:crypto";
import { chatComplete } from "../llm/openaiClient.js";
import { retrieveRelevantProductDocs } from "../ml/productDocuments.js";
import { retrieveRelevantGuidance } from "../ml/embeddings.js";
import { listItemEditEvents, logAuditEvent } from "../repository/auditLogRepository.js";
import { getProductById } from "../repository/productRepository.js";
import { listDocuments } from "../repository/productDossierRepository.js";
import {
  deleteRegulatorQuery,
  getRegulatorQuery,
  insertRegulatorQuery,
  listRegulatorQueries,
  markSaved,
  updateHeader,
  updateItems,
  type AnswerCitation,
  type QueryItem,
  type QueryMode,
  type RegulatorQueryRow,
} from "../repository/regulatorQueryRepository.js";
import { extractDocumentText } from "../utils/documentText.js";
import { ConflictError, UpstreamServiceError, ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { MARKETS, type Market } from "../utils/markets.js";
import type { Product } from "../types.js";

// ---------- Settings (deterministic) ----------

/** Below this, an AI answer is flagged "needs review" and must be confirmed before saving. */
export const CONFIDENCE_GATE = 0.85;
/** FDA 510(k) Additional Information requests: response normally due within 180 days. */
const DEFAULT_RESPONSE_DAYS: Record<Market, number | null> = { US: 180, EU: null };
/** Due-date clock: "Due soon" inside this many days. */
const DUE_SOON_DAYS = 14;
const MAX_QUESTIONS = 40;
const MAX_PREDICTED = 15;
const ANSWER_CONCURRENCY = 3;
const DOC_SOURCES_PER_ANSWER = 6;
const GUIDANCE_SOURCES_PER_ANSWER = 2;
const EXCERPT_CHARS = 1400;
const AUDIT_SOURCE = "regulator-queries";

// ---------- Types returned to the API ----------

export type ClockStatus = "Overdue" | "Due soon" | "On track" | "No due date";

export interface RegulatorQueryView extends RegulatorQueryRow {
  authority: string;
  clock: { status: ClockStatus; daysLeft: number | null };
  counts: { questions: number; answered: number; needsReview: number; reviewed: number };
  confidenceGate: number;
  productDocumentCount?: number;
}

// ---------- Helpers ----------

const todayUtc = () => new Date().toISOString().slice(0, 10);

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days between today (UTC) and the due date. Never computed by a model. */
export function clockStatus(dueOn: string | null, today = todayUtc()): { status: ClockStatus; daysLeft: number | null } {
  if (!dueOn) return { status: "No due date", daysLeft: null };
  const days = Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days < 0) return { status: "Overdue", daysLeft: days };
  if (days <= DUE_SOON_DAYS) return { status: "Due soon", daysLeft: days };
  return { status: "On track", daysLeft: days };
}

const needsReview = (i: QueryItem) =>
  Boolean(i.answer) && !i.reviewed && (i.confidence ?? 0) < CONFIDENCE_GATE;

function toView(row: RegulatorQueryRow, extra: { productDocumentCount?: number } = {}): RegulatorQueryView {
  const items = row.items;
  return {
    ...row,
    authority: MARKETS[row.market].authority,
    clock: row.mode === "respond" ? clockStatus(row.dueOn) : { status: "No due date", daysLeft: null },
    counts: {
      questions: items.length,
      answered: items.filter((i) => i.answer).length,
      needsReview: items.filter(needsReview).length,
      reviewed: items.filter((i) => i.reviewed).length,
    },
    confidenceGate: CONFIDENCE_GATE,
    ...extra,
  };
}

function parseJson<T>(raw: string, what: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new UpstreamServiceError("AI", `could not read the ${what} (invalid JSON).`);
  }
}

const clamp01 = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

function newItem(n: number, question: string, origin: QueryItem["origin"], topic: string | null, rationale: string | null): QueryItem {
  return {
    id: randomUUID(),
    n,
    question: question.trim(),
    topic: topic?.trim() || null,
    origin,
    rationale: rationale?.trim() || null,
    answer: null,
    answerOrigin: null,
    selfConfidence: null,
    grounding: null,
    confidence: null,
    citations: [],
    reviewed: false,
    reviewedAt: null,
    answeredAt: null,
  };
}

const renumber = (items: QueryItem[]) => items.map((it, i) => ({ ...it, n: i + 1 }));

function productSummary(p: Product): string {
  return [
    `Device: ${p.name}${p.model ? ` (model ${p.model})` : ""}${p.version ? `, version ${p.version}` : ""}`,
    p.productLine && `Product line: ${p.productLine}`,
    p.riskClass && `Risk class: ${p.riskClass}`,
    p.fdaProductCode && `FDA product code: ${p.fdaProductCode}`,
    p.fdaSubmissionNumbers && `Prior submissions: ${p.fdaSubmissionNumbers}`,
    p.currentClassification && `Classification: ${p.currentClassification}`,
    p.currentSpec && `Specification summary: ${p.currentSpec.slice(0, 1500)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function assertDraft(row: RegulatorQueryRow) {
  if (row.status === "Saved") {
    throw new ConflictError(`${row.displayId} is saved and can no longer be changed.`);
  }
}

// ---------- Respond: questions from the regulator's letter ----------

const EXTRACT_SYSTEM = [
  "You split a regulator's letter about a medical device into its individual questions / deficiencies.",
  "The letter may be an FDA Additional Information (AI) request, an FDA deficiency letter, or EU MDR notified-body non-conformities / questions.",
  'Return JSON: {"title": string, "regulatorReference": string|null, "questions": [{"text": string, "topic": string}]}',
  "Rules:",
  "- One entry per numbered deficiency / question. Keep sub-requests (a, b, c) inside their parent deficiency's text.",
  "- Copy the regulator's wording verbatim. You may drop the leading number. Never paraphrase, add or merge unrelated questions.",
  "- Ignore greetings, signatures, contact details and general process text unless it contains an actual request.",
  "- topic: 2–4 words, e.g. 'Biocompatibility', 'Software', 'Performance testing', 'Labeling'.",
  "- title: short title for the letter, e.g. 'FDA AI request – K251234'.",
  "- regulatorReference: submission / file number mentioned in the letter (e.g. K251234), or null.",
  "- If the text contains no questions or requests, return an empty questions array.",
].join("\n");

export async function createFromLetter(input: {
  productId: string;
  market: Market;
  text?: string | null;
  file?: { originalname: string; size: number; buffer: Buffer } | null;
  regulatorReference?: string | null;
  receivedOn?: string | null;
  dueOn?: string | null;
}): Promise<RegulatorQueryView> {
  const product = await getProductById(input.productId);

  const parts: string[] = [];
  let fileName: string | null = null;
  if (input.file) {
    const doc = await extractDocumentText(input.file);
    fileName = doc.fileName;
    parts.push(doc.text);
  }
  if (input.text?.trim()) parts.push(input.text.trim());
  const letter = parts.join("\n\n").slice(0, 80_000);
  if (!letter.trim()) throw new ValidationError("Upload the regulator's letter or paste its questions.");

  const raw = await chatComplete(
    EXTRACT_SYSTEM,
    `REGULATOR: ${MARKETS[input.market].authority}\nDEVICE: ${product.name}\n\nLETTER:\n${letter}`,
    { jsonMode: true, temperature: 0 },
  );
  const parsed = parseJson<{ title?: string; regulatorReference?: string | null; questions?: { text?: string; topic?: string }[] }>(
    raw,
    "questions",
  );
  const questions = (parsed.questions ?? [])
    .filter((q) => typeof q?.text === "string" && q.text.trim().length > 3)
    .slice(0, MAX_QUESTIONS);
  if (!questions.length) {
    throw new ValidationError("No questions were found in this text. Check that it is the regulator's letter.");
  }

  const receivedOn = input.receivedOn || todayUtc();
  const defaultDays = DEFAULT_RESPONSE_DAYS[input.market];
  const dueOn = input.dueOn || (defaultDays ? addDays(receivedOn, defaultDays) : null);

  const row = await insertRegulatorQuery({
    productId: product.id,
    mode: "respond",
    market: input.market,
    title: (parsed.title?.trim() || `${MARKETS[input.market].authority} questions – ${product.name}`).slice(0, 200),
    regulatorReference: input.regulatorReference?.trim() || parsed.regulatorReference?.trim() || null,
    receivedOn,
    dueOn,
    sourceFileName: fileName,
    sourceText: letter,
    items: questions.map((q, i) => newItem(i + 1, q.text!, "regulator", q.topic ?? null, null)),
  });
  await logAuditEvent({
    source: AUDIT_SOURCE,
    detail: { event: "QUERY_LOGGED", queryId: row.id, displayId: row.displayId, mode: "respond", questions: questions.length, fileName },
  });
  return toView(row);
}

// ---------- Prepare: AI-predicted questions ----------

const PREDICT_SYSTEM = (market: Market, count: number) =>
  [
    market === "US"
      ? "You are an experienced FDA CDRH lead reviewer assessing a 510(k) for the device below."
      : "You are an experienced EU MDR notified-body assessor reviewing the technical documentation of the device below.",
    `Predict the ${count} questions / deficiencies you would most likely raise in ${
      market === "US" ? "an Additional Information (AI) request" : "your technical documentation review"
    }.`,
    "Base them on the device information and the documentation excerpts: prioritise gaps or weak points that are visible",
    "(missing or unclear test data, intended use / indications, predicate or equivalence, standards and their editions,",
    "software / cybersecurity, biocompatibility, sterilization / shelf life, electrical safety / EMC, labeling, clinical evidence, risk management).",
    "Write each question the way the regulator would phrase it. Do not invent facts about the device.",
    'Return JSON: {"questions": [{"text": string, "topic": string, "rationale": string}]}',
    "rationale: one sentence on why this is likely to be asked, referring to what the excerpts show or lack.",
  ].join("\n");

const PREDICT_SEARCH =
  "intended use indications device description performance testing bench verification validation " +
  "biocompatibility sterilization shelf life software cybersecurity electrical safety EMC labeling clinical risk management predicate";

export async function createPrediction(input: { productId: string; market: Market; count?: number }): Promise<RegulatorQueryView> {
  const product = await getProductById(input.productId);
  const docs = await listDocuments(product.id);
  if (!docs.length) {
    throw new ValidationError(
      `${product.name} has no documents yet. Upload its technical documentation on the Products page first, so questions can be predicted from it.`,
    );
  }
  const count = Math.min(MAX_PREDICTED, Math.max(3, Math.round(input.count ?? 8)));
  const chunks = await retrieveRelevantProductDocs(product.id, PREDICT_SEARCH, 14);
  const excerpts = chunks.map((c, i) => `[${i + 1}] ${c.fileName} (${c.docType})\n${c.chunkText.slice(0, 1000)}`).join("\n\n---\n\n");
  const docList = docs.map((d) => `- ${d.fileName} (${d.docType})`).join("\n");

  const raw = await chatComplete(
    PREDICT_SYSTEM(input.market, count),
    `${productSummary(product)}\n\nDOCUMENTS ON FILE:\n${docList}\n\nDOCUMENTATION EXCERPTS:\n${excerpts || "(none)"}`,
    { jsonMode: true, temperature: 0.3 },
  );
  const parsed = parseJson<{ questions?: { text?: string; topic?: string; rationale?: string }[] }>(raw, "predicted questions");
  const questions = (parsed.questions ?? []).filter((q) => typeof q?.text === "string" && q.text.trim().length > 3).slice(0, count);
  if (!questions.length) throw new UpstreamServiceError("AI", "no questions were predicted. Try again.");

  const row = await insertRegulatorQuery({
    productId: product.id,
    mode: "prepare",
    market: input.market,
    title: `Predicted ${MARKETS[input.market].authority} questions – ${product.name}`.slice(0, 200),
    regulatorReference: null,
    receivedOn: null,
    dueOn: null,
    sourceFileName: null,
    sourceText: null,
    items: questions.map((q, i) => newItem(i + 1, q.text!, "ai-predicted", q.topic ?? null, q.rationale ?? null)),
  });
  await logAuditEvent({
    source: AUDIT_SOURCE,
    detail: { event: "QUESTIONS_PREDICTED", queryId: row.id, displayId: row.displayId, questions: questions.length },
  });
  return toView(row, { productDocumentCount: docs.length });
}

// ---------- Answers ----------

const ANSWER_SYSTEM = (market: Market, deviceName: string) =>
  [
    `You draft the manufacturer's response to a ${MARKETS[market].authority} reviewer's question about the medical device "${deviceName}".`,
    "Use ONLY the numbered SOURCES. Sources marked PRODUCT DOCUMENT are the manufacturer's own evidence; sources marked GUIDANCE only explain what the regulator expects and are not evidence about this device.",
    "Rules:",
    "- Answer the question directly and completely, in the professional tone of a regulatory response.",
    "- Cite each factual statement with its source number in square brackets, e.g. [2] or [1][3].",
    "- Never invent test results, numbers, standard editions, document IDs or dates.",
    "- Where the sources do not contain the evidence needed, say so plainly and add a line '**Action needed:** …' describing what the manufacturer must provide (e.g. a test report).",
    "- Use short paragraphs or bullet lists. Markdown allowed: **bold**, lists.",
    'Return JSON: {"answer": string, "citedSources": number[], "selfConfidence": number}',
    "selfConfidence: 0–1, how fully the sources support a complete answer (low if evidence is missing).",
  ].join("\n");

async function draftAnswer(product: Product, market: Market, item: QueryItem): Promise<QueryItem> {
  const searchText = `${item.topic ?? ""} ${item.question}`.slice(0, 4000);
  const [docHits, guidanceHits] = await Promise.all([
    retrieveRelevantProductDocs(product.id, searchText, DOC_SOURCES_PER_ANSWER).catch((err) => {
      logger.warn("Regulator queries: product document search failed", { error: err instanceof Error ? err.message : String(err) });
      return [];
    }),
    retrieveRelevantGuidance(searchText, GUIDANCE_SOURCES_PER_ANSWER, [MARKETS[market].guidanceJurisdiction]).catch(() => []),
  ]);

  const sources: AnswerCitation[] = [
    ...docHits.map((h, i) => ({
      n: i + 1,
      kind: "product-document" as const,
      documentId: h.documentId,
      fileName: h.fileName,
      docType: h.docType,
      excerpt: h.chunkText.slice(0, EXCERPT_CHARS),
      score: round2(h.score),
    })),
    ...guidanceHits.map((g, i) => ({
      n: docHits.length + i + 1,
      kind: "guidance" as const,
      documentId: null,
      fileName: g.sourceDoc,
      docType: "Regulator guidance",
      excerpt: g.chunkText.slice(0, EXCERPT_CHARS),
      score: round2(g.score ?? 0),
    })),
  ];

  const sourcesBlock = sources.length
    ? sources.map((s) => `[${s.n}] ${s.kind === "guidance" ? "GUIDANCE" : "PRODUCT DOCUMENT"} — ${s.fileName}\n${s.excerpt}`).join("\n\n---\n\n")
    : "(no sources found — the device has no matching documents)";

  const raw = await chatComplete(
    ANSWER_SYSTEM(market, product.name),
    `QUESTION ${item.n}${item.topic ? ` (${item.topic})` : ""}:\n${item.question}\n\nSOURCES:\n${sourcesBlock}`,
    { jsonMode: true, temperature: 0.2 },
  );
  const parsed = parseJson<{ answer?: string; citedSources?: unknown[]; selfConfidence?: unknown }>(raw, "answer");
  const answer = String(parsed.answer ?? "").trim();
  if (!answer) throw new UpstreamServiceError("AI", "returned an empty answer.");

  // Grounding is computed here, not by the model: the share of citations that point at a
  // real product document from this device (guidance is context, not evidence).
  const inText = [...answer.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1]));
  const declared = (parsed.citedSources ?? []).map(Number).filter(Number.isFinite);
  const cited = [...new Set([...declared, ...inText])];
  const evidence = new Set(sources.filter((s) => s.kind === "product-document").map((s) => s.n));
  const grounding = cited.length ? cited.filter((n) => evidence.has(n)).length / cited.length : 0;
  const selfConfidence = clamp01(parsed.selfConfidence);
  const confidence = round2(0.5 * selfConfidence + 0.5 * grounding);

  const validCited = new Set(cited.filter((n) => sources.some((s) => s.n === n)));
  return {
    ...item,
    answer,
    answerOrigin: "ai-generated",
    aiAnswer: answer,
    aiConfidence: confidence,
    selfConfidence: round2(selfConfidence),
    grounding: round2(grounding),
    confidence,
    // Keep every source that was offered, cited ones first, so the reviewer sees the evidence.
    citations: [...sources].sort((a, b) => Number(validCited.has(b.n)) - Number(validCited.has(a.n)) || a.n - b.n),
    reviewed: false,
    reviewedAt: null,
    answeredAt: new Date().toISOString(),
  };
}

export async function generateAnswers(id: string, itemIds?: string[]): Promise<RegulatorQueryView> {
  const row = await getRegulatorQuery(id);
  assertDraft(row);
  const product = await getProductById(row.productId);
  const wanted = itemIds?.length ? new Set(itemIds) : null;
  const targets = row.items.filter((i) => (wanted ? wanted.has(i.id) : true));
  if (!targets.length) throw new ValidationError("No questions selected.");

  const results = new Map<string, QueryItem>();
  const failures: number[] = [];
  for (let i = 0; i < targets.length; i += ANSWER_CONCURRENCY) {
    const batch = targets.slice(i, i + ANSWER_CONCURRENCY);
    const settled = await Promise.allSettled(batch.map((item) => draftAnswer(product, row.market, item)));
    settled.forEach((s, j) => {
      if (s.status === "fulfilled") results.set(batch[j].id, s.value);
      else {
        failures.push(batch[j].n);
        logger.warn("Regulator queries: answer failed", {
          queryId: id,
          question: batch[j].n,
          error: s.reason instanceof Error ? s.reason.message : String(s.reason),
        });
      }
    });
  }
  if (!results.size) {
    throw new UpstreamServiceError("AI", "no answers could be generated. Check the AI connection and try again.");
  }

  // Re-read so edits made meanwhile in another tab aren't overwritten for other questions.
  const latest = await getRegulatorQuery(id);
  assertDraft(latest);
  const updated = await updateItems(id, latest.items.map((it) => results.get(it.id) ?? it));
  await logAuditEvent({
    source: AUDIT_SOURCE,
    detail: {
      event: "ANSWERS_DRAFTED",
      queryId: id,
      displayId: row.displayId,
      // AI-usage record: which answers AI drafted and at what confidence.
      answers: [...results.values()].map((r) => ({ n: r.n, confidence: r.confidence, grounding: r.grounding })),
      failed: failures,
    },
  });
  return toView(updated);
}

// ---------- Human edits ----------

export async function addQuestion(id: string, question: string, topic?: string | null): Promise<RegulatorQueryView> {
  const row = await getRegulatorQuery(id);
  assertDraft(row);
  if (row.items.length >= MAX_QUESTIONS) throw new ValidationError(`At most ${MAX_QUESTIONS} questions per record.`);
  const items = renumber([...row.items, newItem(0, question, "manual", topic ?? null, null)]);
  const updated = await updateItems(id, items);
  await logAuditEvent({ source: AUDIT_SOURCE, detail: { event: "QUESTION_ADDED", queryId: id, n: items.length } });
  return toView(updated);
}

export async function editItem(
  id: string,
  itemId: string,
  patch: { question?: string; topic?: string | null; answer?: string; reviewed?: boolean },
): Promise<RegulatorQueryView> {
  const row = await getRegulatorQuery(id);
  assertDraft(row);
  const item = row.items.find((i) => i.id === itemId);
  if (!item) throw new ValidationError("Question not found in this record.");

  const next: QueryItem = { ...item };
  const changed: string[] = [];
  if (patch.question !== undefined && patch.question.trim() !== item.question) {
    next.question = patch.question.trim();
    changed.push("question");
  }
  if (patch.topic !== undefined) {
    next.topic = patch.topic?.trim() || null;
    changed.push("topic");
  }
  if (patch.answer !== undefined && patch.answer.trim() !== (item.answer ?? "")) {
    // Keep the AI's draft so the "AI generated" view can still show it next to the human edit.
    if (item.answerOrigin === "ai-generated" && item.answer) {
      next.aiAnswer = item.aiAnswer ?? item.answer;
      next.aiConfidence = item.aiConfidence ?? item.confidence;
    }
    // Content written or edited by a person: confidence 1.0, counts as reviewed.
    next.answer = patch.answer.trim() || null;
    next.answerOrigin = next.answer ? "edited" : null;
    next.confidence = next.answer ? 1 : null;
    next.reviewed = Boolean(next.answer);
    next.reviewedAt = next.answer ? new Date().toISOString() : null;
    changed.push("answer");
  }
  if (patch.reviewed !== undefined && patch.answer === undefined) {
    if (patch.reviewed && !next.answer) throw new ValidationError("There is no answer to confirm yet.");
    next.reviewed = patch.reviewed;
    next.reviewedAt = patch.reviewed ? new Date().toISOString() : null;
    changed.push(patch.reviewed ? "confirmed" : "unconfirmed");
  }
  if (!changed.length) return toView(row);

  const updated = await updateItems(id, row.items.map((i) => (i.id === itemId ? next : i)));
  await logAuditEvent({
    source: AUDIT_SOURCE,
    detail: {
      event: "ITEM_EDITED",
      queryId: id,
      itemId,
      n: item.n,
      changed,
      // Prior values stay readable in the audit trail.
      previous: {
        question: changed.includes("question") ? item.question : undefined,
        answer: changed.includes("answer") ? item.answer : undefined,
        answerOrigin: changed.includes("answer") ? item.answerOrigin : undefined,
      },
    },
  });
  return toView(updated);
}

export async function removeItem(id: string, itemId: string): Promise<RegulatorQueryView> {
  const row = await getRegulatorQuery(id);
  assertDraft(row);
  const item = row.items.find((i) => i.id === itemId);
  if (!item) throw new ValidationError("Question not found in this record.");
  const updated = await updateItems(id, renumber(row.items.filter((i) => i.id !== itemId)));
  await logAuditEvent({
    source: AUDIT_SOURCE,
    detail: { event: "QUESTION_REMOVED", queryId: id, n: item.n, question: item.question, answer: item.answer },
  });
  return toView(updated);
}

export async function updateDetails(
  id: string,
  patch: { title?: string; regulatorReference?: string | null; receivedOn?: string | null; dueOn?: string | null },
): Promise<RegulatorQueryView> {
  const row = await getRegulatorQuery(id);
  assertDraft(row);
  const updated = await updateHeader(id, patch);
  await logAuditEvent({ source: AUDIT_SOURCE, detail: { event: "DETAILS_EDITED", queryId: id, patch } });
  return toView(updated);
}

// ---------- Save / read ----------

export async function saveRegulatorQuery(id: string, savedBy: string, notes: string | null): Promise<RegulatorQueryView> {
  const row = await getRegulatorQuery(id);
  assertDraft(row);
  const name = savedBy.trim();
  if (!name) throw new ValidationError("Enter your name to save.");
  if (!row.items.length) throw new ValidationError("There are no questions to save.");

  const unanswered = row.items.filter((i) => !i.answer).map((i) => i.n);
  if (unanswered.length) {
    throw new ConflictError(`Answer every question before saving. Not answered yet: ${unanswered.map((n) => `Q${n}`).join(", ")}.`);
  }
  // Save gate: low-confidence AI answers must be confirmed or edited by a person (no bulk accept).
  const pending = row.items.filter(needsReview).map((i) => i.n);
  if (pending.length) {
    throw new ConflictError(
      `Review the flagged answers before saving (confidence below ${Math.round(CONFIDENCE_GATE * 100)}%): ${pending
        .map((n) => `Q${n}`)
        .join(", ")}. Edit them or click "Confirm".`,
    );
  }
  const updated = await markSaved(id, name, notes?.trim() || null);
  await logAuditEvent({
    source: AUDIT_SOURCE,
    detail: { event: "RECORD_SAVED", queryId: id, displayId: row.displayId, savedBy: name, questions: row.items.length },
  });
  return toView(updated);
}

export async function getRegulatorQueryView(id: string): Promise<RegulatorQueryView> {
  const row = await getRegulatorQuery(id);
  const docs = await listDocuments(row.productId).catch(() => []);
  const items = await withAiOriginals(row).catch(() => row.items);
  return toView({ ...row, items }, { productDocumentCount: docs.length });
}

/**
 * Records edited before the AI draft was kept on the item: recover it from the audit trail
 * (the ITEM_EDITED event that replaced an AI-generated answer). Read-only — nothing is rewritten.
 */
async function withAiOriginals(row: RegulatorQueryRow): Promise<QueryItem[]> {
  const missing = row.items.filter((i) => i.answerOrigin === "edited" && i.aiAnswer == null);
  if (!missing.length) return row.items;
  const events = await listItemEditEvents(AUDIT_SOURCE, row.id);
  const found = new Map<string, string>();
  for (const e of events) {
    const prev = e.previous as { answer?: unknown; answerOrigin?: unknown } | undefined;
    if (prev?.answerOrigin !== "ai-generated" || typeof prev.answer !== "string") continue;
    // Newer events carry itemId; older ones only the question number.
    const item = e.itemId ? row.items.find((i) => i.id === e.itemId) : row.items.find((i) => i.n === e.n);
    if (item) found.set(item.id, prev.answer); // latest AI draft wins
  }
  return row.items.map((i) => (i.aiAnswer == null && found.has(i.id) ? { ...i, aiAnswer: found.get(i.id)! } : i));
}

export async function listRegulatorQueryViews(savedOnly: boolean, mode?: QueryMode): Promise<RegulatorQueryView[]> {
  const rows = await listRegulatorQueries({ savedOnly });
  return rows.filter((r) => !mode || r.mode === mode).map((r) => toView(r));
}

export async function deleteDraft(id: string): Promise<void> {
  const row = await getRegulatorQuery(id);
  assertDraft(row);
  await deleteRegulatorQuery(id);
  await logAuditEvent({ source: AUDIT_SOURCE, detail: { event: "DRAFT_DELETED", queryId: id, displayId: row.displayId } });
}
