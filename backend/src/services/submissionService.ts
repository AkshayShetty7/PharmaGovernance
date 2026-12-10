import { query } from "../db.js";
import { chatComplete } from "../llm/openaiClient.js";
import { buildSubmissionPrompt, SUBMISSION_SYSTEM_PROMPT, submissionDocType } from "../llm/submissionPrompts.js";
import { ANALYSING, getChangeByDisplayId, type ChangeRow } from "../repository/changeRepository.js";
import { getLatestReportForChange } from "../repository/reportRepository.js";
import { getProductById } from "../repository/productRepository.js";
import { listCertificates } from "../repository/productDossierRepository.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import { ValidationError } from "../utils/errors.js";
import { MARKETS, marketOfAuthority, type Market } from "../utils/markets.js";
import type { RegulatoryDecision } from "../types.js";

/**
 * Regulator documents for a change: the 510(k) / PMA-supplement draft (US) or
 * the notified-body notification (EU), created by writing it, uploading it or
 * generating it with AI.
 *
 * Every save is a new version stored as an audit_log event (no new table), so
 * the full history — who/what produced each version — stays traceable.
 *
 * Nothing is sent to FDA or a notified body from here: submissions go through
 * the FDA CDRH Portal (eSTAR) / the notified body's own portal after RA sign-off.
 * `recordSubmission` only records that it was submitted, and its reference.
 */

const DRAFT = "submission-draft";
const RECORDED = "submission-recorded";
/** Decisions for which the authority must receive something. */
const NEEDS_DOCUMENT = ["Submission required", "Notification required"];
const MAX_CONTENT_CHARS = 200_000;

export type DraftOrigin = "ai-generated" | "written" | "uploaded" | "edited";

export interface SubmissionVersion {
  version: number;
  origin: DraftOrigin;
  savedAt: string;
  fileName?: string | null;
}

export interface SubmissionState {
  market: Market;
  authority: string;
  docType: string;
  title: string;
  /** Latest version's text, or null if nothing has been saved yet. */
  content: string | null;
  versions: SubmissionVersion[];
  submitted: { reference: string; submittedOn: string; submittedBy: string; draftVersion: number | null; recordedAt: string } | null;
}

interface DraftDetail {
  market: Market;
  authority: string;
  docType: string;
  title: string;
  content: string;
  origin: DraftOrigin;
  fileName?: string | null;
  version: number;
  reportId: string;
}

export function parseMarketParam(value: string): Market {
  const m = value.trim().toUpperCase();
  if (!(m in MARKETS)) throw new ValidationError(`Unknown market "${value}". Use ${Object.keys(MARKETS).join(" or ")}.`);
  return m as Market;
}

/** The assessment's decision for this market — must say a submission / notification is needed. */
async function requireDecision(change: ChangeRow, market: Market) {
  if (change.status === ANALYSING) throw new ValidationError("Wait for the AI assessment to finish.");
  const report = await getLatestReportForChange(change.id);
  const decision = (report.output.regulatoryDecisions ?? []).find((d) => marketOfAuthority(d) === market);
  if (!decision) {
    throw new ValidationError(
      `This assessment has no regulatory decision for ${MARKETS[market].authority}. Re-run the analysis to add one.`,
    );
  }
  if (!NEEDS_DOCUMENT.includes(decision.decision)) {
    throw new ValidationError(
      `The assessment for ${decision.authority} is "${decision.decision}" — no document needs to go to the authority.`,
    );
  }
  return { report, decision };
}

async function events<T>(changeId: string, source: string): Promise<(T & { created_at: string })[]> {
  const res = await query<{ detail: T; created_at: string }>(
    "SELECT detail, created_at FROM audit_log WHERE change_id = $1 AND source = $2 ORDER BY created_at ASC",
    [changeId, source],
  );
  return res.rows.map((r) => ({ ...r.detail, created_at: new Date(r.created_at).toISOString() }));
}

function stateFor(
  market: Market,
  decision: RegulatoryDecision,
  drafts: (DraftDetail & { created_at: string })[],
  recorded: { market: Market; reference: string; submittedOn: string; submittedBy: string; draftVersion: number | null; created_at: string }[],
): SubmissionState {
  const { docType, title } = submissionDocType(market, decision);
  const mine = drafts.filter((d) => d.market === market);
  const latest = mine.at(-1);
  const rec = recorded.filter((r) => r.market === market).at(-1);
  return {
    market,
    authority: decision.authority,
    docType,
    title,
    content: latest?.content ?? null,
    versions: mine.map((d) => ({ version: d.version, origin: d.origin, savedAt: d.created_at, fileName: d.fileName ?? null })),
    submitted: rec
      ? { reference: rec.reference, submittedOn: rec.submittedOn, submittedBy: rec.submittedBy, draftVersion: rec.draftVersion, recordedAt: rec.created_at }
      : null,
  };
}

/** Documents for every market whose decision needs one. */
export async function listSubmissions(displayId: string): Promise<SubmissionState[]> {
  const change = await getChangeByDisplayId(displayId);
  let decisions: RegulatoryDecision[] = [];
  try {
    decisions = (await getLatestReportForChange(change.id)).output.regulatoryDecisions ?? [];
  } catch {
    return []; // no report yet
  }
  const drafts = await events<DraftDetail>(change.id, DRAFT);
  const recorded = await events<{ market: Market; reference: string; submittedOn: string; submittedBy: string; draftVersion: number | null }>(change.id, RECORDED);
  const out: SubmissionState[] = [];
  for (const d of decisions) {
    const market = marketOfAuthority(d);
    if (market && NEEDS_DOCUMENT.includes(d.decision)) out.push(stateFor(market, d, drafts, recorded));
  }
  return out;
}

async function getState(change: ChangeRow, market: Market, decision: RegulatoryDecision): Promise<SubmissionState> {
  const drafts = await events<DraftDetail>(change.id, DRAFT);
  const recorded = await events<{ market: Market; reference: string; submittedOn: string; submittedBy: string; draftVersion: number | null }>(change.id, RECORDED);
  return stateFor(market, decision, drafts, recorded);
}

async function saveVersion(
  change: ChangeRow,
  market: Market,
  decision: RegulatoryDecision,
  reportId: string,
  input: { content: string; origin: DraftOrigin; fileName?: string | null },
): Promise<SubmissionState> {
  const content = input.content.trim();
  if (!content) throw new ValidationError("The document is empty.");
  if (content.length > MAX_CONTENT_CHARS) throw new ValidationError("The document is too long (max 200,000 characters).");
  const previous = (await events<DraftDetail>(change.id, DRAFT)).filter((d) => d.market === market);
  const { docType, title } = submissionDocType(market, decision);
  const detail: DraftDetail = {
    market,
    authority: decision.authority,
    docType,
    title,
    content,
    origin: input.origin,
    fileName: input.fileName ?? null,
    version: (previous.at(-1)?.version ?? 0) + 1,
    reportId,
  };
  await logAuditEvent({ changeId: change.id, source: DRAFT, dataVersion: reportId, detail: { ...detail } });
  return getState(change, market, decision);
}

/** AI writes the draft from the assessment + product records; saved as a new version. */
export async function generateSubmissionDraft(displayId: string, market: Market): Promise<SubmissionState> {
  const change = await getChangeByDisplayId(displayId);
  const { report, decision } = await requireDecision(change, market);
  const product = await getProductById(change.product_id);
  const certificates = (await listCertificates(product.id)).map((c) => ({
    certType: c.certType,
    certNumber: c.certNumber,
    authority: c.authority,
    expiresOn: c.expiresOn,
    status: c.status,
  }));
  const { docType } = submissionDocType(market, decision);
  const prompt = buildSubmissionPrompt({ market, docType, decision, product, report: report.output, certificates });
  const content = await chatComplete(SUBMISSION_SYSTEM_PROMPT, prompt, { temperature: 0.2 });
  return saveVersion(change, market, decision, report.id, { content, origin: "ai-generated" });
}

/** Written in the app, edited, or uploaded (text extracted by the caller). */
export async function saveSubmissionDraft(
  displayId: string,
  market: Market,
  input: { content: string; origin: DraftOrigin; fileName?: string | null },
): Promise<SubmissionState> {
  const change = await getChangeByDisplayId(displayId);
  const { report, decision } = await requireDecision(change, market);
  return saveVersion(change, market, decision, report.id, input);
}

/** Records that the document was submitted outside the app (portal reference, date, who). */
export async function recordSubmission(
  displayId: string,
  market: Market,
  input: { reference: string; submittedOn: string; submittedBy: string },
): Promise<SubmissionState> {
  const change = await getChangeByDisplayId(displayId);
  const { decision } = await requireDecision(change, market);
  const drafts = (await events<DraftDetail>(change.id, DRAFT)).filter((d) => d.market === market);
  if (!drafts.length) throw new ValidationError("Save a draft before recording the submission.");
  await logAuditEvent({
    changeId: change.id,
    source: RECORDED,
    detail: {
      market,
      authority: decision.authority,
      reference: input.reference.trim(),
      submittedOn: input.submittedOn,
      submittedBy: input.submittedBy.trim(),
      draftVersion: drafts.at(-1)!.version,
    },
  });
  return getState(change, market, decision);
}
