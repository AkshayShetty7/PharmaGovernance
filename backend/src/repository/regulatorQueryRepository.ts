import { query } from "../db.js";
import { NotFoundError } from "../utils/errors.js";
import type { Market } from "../utils/markets.js";

/** Storage for Regulator Queries (migration 021). */

export type QueryMode = "respond" | "prepare";
export type QuestionOrigin = "regulator" | "ai-predicted" | "manual";
export type AnswerOrigin = "ai-generated" | "edited";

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
  origin: QuestionOrigin;
  /** Prepare mode: why AI expects a reviewer to ask this. */
  rationale: string | null;
  answer: string | null;
  answerOrigin: AnswerOrigin | null;
  /** The AI's own draft, kept when a person edits the answer (absent on records from before this was added). */
  aiAnswer?: string | null;
  /** Confidence of that AI draft (the live `confidence` becomes 1.0 once a person edits). */
  aiConfidence?: number | null;
  selfConfidence: number | null;
  grounding: number | null;
  confidence: number | null;
  citations: AnswerCitation[];
  reviewed: boolean;
  reviewedAt: string | null;
  answeredAt: string | null;
}

export interface RegulatorQueryRow {
  id: string;
  displayId: string;
  productId: string;
  productName: string;
  mode: QueryMode;
  market: Market;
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
}

const dateOnly = (v: unknown): string | null => {
  if (!v) return null;
  if (v instanceof Date) {
    // DATE columns arrive as local-midnight Date objects; keep the calendar date.
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, "0");
    const d = String(v.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(v).slice(0, 10);
};
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

function toRow(r: any): RegulatorQueryRow {
  return {
    id: r.id,
    displayId: r.display_id,
    productId: r.product_id,
    productName: r.product_name ?? "",
    mode: r.mode,
    market: r.market,
    title: r.title,
    regulatorReference: r.regulator_reference,
    receivedOn: dateOnly(r.received_on),
    dueOn: dateOnly(r.due_on),
    sourceFileName: r.source_file_name,
    sourceText: r.source_text ?? null,
    items: Array.isArray(r.items) ? r.items : [],
    status: r.status,
    savedBy: r.saved_by,
    savedAt: iso(r.saved_at),
    notes: r.notes,
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
  };
}

const SELECT = `SELECT q.*, p.name AS product_name
  FROM regulator_queries q JOIN products p ON p.id = q.product_id`;

export async function insertRegulatorQuery(input: {
  productId: string;
  mode: QueryMode;
  market: Market;
  title: string;
  regulatorReference: string | null;
  receivedOn: string | null;
  dueOn: string | null;
  sourceFileName: string | null;
  sourceText: string | null;
  items: QueryItem[];
}): Promise<RegulatorQueryRow> {
  const res = await query<{ id: string }>(
    `INSERT INTO regulator_queries
       (product_id, mode, market, title, regulator_reference, received_on, due_on,
        source_file_name, source_text, items)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    [
      input.productId,
      input.mode,
      input.market,
      input.title,
      input.regulatorReference,
      input.receivedOn,
      input.dueOn,
      input.sourceFileName,
      input.sourceText,
      JSON.stringify(input.items),
    ],
  );
  return getRegulatorQuery(res.rows[0].id);
}

export async function getRegulatorQuery(id: string): Promise<RegulatorQueryRow> {
  const res = await query<any>(`${SELECT} WHERE q.id = $1`, [id]);
  if (!res.rows[0]) throw new NotFoundError("Regulator query not found");
  return toRow(res.rows[0]);
}

/** List without the (possibly long) letter text. */
export async function listRegulatorQueries(opts: { savedOnly: boolean }): Promise<RegulatorQueryRow[]> {
  const res = await query<any>(
    `${SELECT} ${opts.savedOnly ? "WHERE q.status = 'Saved'" : ""}
     ORDER BY q.updated_at DESC
     LIMIT 500`,
  );
  return res.rows.map((r) => ({ ...toRow(r), sourceText: null }));
}

export async function updateItems(id: string, items: QueryItem[]): Promise<RegulatorQueryRow> {
  const res = await query(
    `UPDATE regulator_queries SET items = $2, updated_at = now() WHERE id = $1`,
    [id, JSON.stringify(items)],
  );
  if (res.rowCount === 0) throw new NotFoundError("Regulator query not found");
  return getRegulatorQuery(id);
}

export async function updateHeader(
  id: string,
  patch: { title?: string; regulatorReference?: string | null; receivedOn?: string | null; dueOn?: string | null },
): Promise<RegulatorQueryRow> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  const add = (col: string, v: unknown) => {
    params.push(v);
    sets.push(`${col} = $${params.length}`);
  };
  if (patch.title !== undefined) add("title", patch.title);
  if (patch.regulatorReference !== undefined) add("regulator_reference", patch.regulatorReference);
  if (patch.receivedOn !== undefined) add("received_on", patch.receivedOn);
  if (patch.dueOn !== undefined) add("due_on", patch.dueOn);
  if (sets.length) {
    const res = await query(
      `UPDATE regulator_queries SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`,
      params,
    );
    if (res.rowCount === 0) throw new NotFoundError("Regulator query not found");
  }
  return getRegulatorQuery(id);
}

export async function markSaved(id: string, savedBy: string, notes: string | null): Promise<RegulatorQueryRow> {
  const res = await query(
    `UPDATE regulator_queries
        SET status = 'Saved', saved_by = $2, saved_at = now(), notes = $3, updated_at = now()
      WHERE id = $1`,
    [id, savedBy, notes],
  );
  if (res.rowCount === 0) throw new NotFoundError("Regulator query not found");
  return getRegulatorQuery(id);
}

export async function deleteRegulatorQuery(id: string): Promise<void> {
  const res = await query(`DELETE FROM regulator_queries WHERE id = $1`, [id]);
  if (res.rowCount === 0) throw new NotFoundError("Regulator query not found");
}
