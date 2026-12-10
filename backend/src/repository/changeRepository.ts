import { db, query, type Queryable } from "../db.js";
import { NotFoundError } from "../utils/errors.js";
import type { ChangeRequestSummary, RiskLevel } from "../types.js";

export const ANALYSING = "Analysing";
export const ANALYSIS_FAILED = "Analysis Failed";

export interface ChangeRow {
  id: string;
  display_id: string | null;
  product_id: string;
  product_name: string;
  change_type: string;
  change_type_auto: boolean;
  description: string;
  status: string;
  risk: RiskLevel | null;
  owner: string | null;
  target_markets: string[] | null;
  analysis_error: string | null;
  created_at: string;
}

function toSummary(row: ChangeRow): ChangeRequestSummary {
  return {
    id: row.display_id ?? row.id,
    product: row.product_name,
    changeType: row.change_type,
    risk: (row.risk ?? "Medium") as RiskLevel,
    status: row.status,
    submitted: new Date(row.created_at).toISOString(),
  };
}

const SELECT_WITH_PRODUCT = `
  SELECT c.id, c.display_id, c.product_id, p.name AS product_name,
         c.change_type, c.change_type_auto, c.description, c.status, c.risk, c.owner,
         c.target_markets, c.analysis_error, c.created_at
  FROM changes c
  JOIN products p ON p.id = c.product_id
`;

export async function listChanges(): Promise<ChangeRequestSummary[]> {
  const res = await query<ChangeRow>(
    `${SELECT_WITH_PRODUCT} WHERE c.archived_at IS NULL ORDER BY c.created_at DESC`,
  );
  return res.rows.map(toSummary);
}

export async function getChangeByDisplayId(
  displayId: string,
): Promise<ChangeRow> {
  const res = await query<ChangeRow>(
    `${SELECT_WITH_PRODUCT} WHERE c.display_id = $1 OR c.id::text = $1`,
    [displayId],
  );
  if (res.rows.length === 0)
    throw new NotFoundError(`Change request ${displayId} not found`);
  return res.rows[0];
}

export async function getChangeById(changeId: string): Promise<ChangeRow> {
  const res = await query<ChangeRow>(`${SELECT_WITH_PRODUCT} WHERE c.id = $1`, [
    changeId,
  ]);
  if (res.rows.length === 0)
    throw new NotFoundError(`Change ${changeId} not found`);
  return res.rows[0];
}

export async function listChangeIdsWithStatus(
  status: string,
): Promise<string[]> {
  const res = await query<{ id: string }>(
    "SELECT id FROM changes WHERE status = $1 AND archived_at IS NULL ORDER BY created_at ASC",
    [status],
  );
  return res.rows.map((r) => r.id);
}

export async function createChange(
  input: {
    productId: string;
    changeType: string;
    changeTypeAuto: boolean;
    description: string;
    owner?: string;
    targetMarkets?: string[];
  },
  conn: Queryable = db,
): Promise<ChangeRow> {
  const res = await conn.query<ChangeRow>(
    `WITH inserted AS (
       INSERT INTO changes (display_id, product_id, change_type, change_type_auto, description, owner, status, target_markets)
       VALUES ('CHG-' || nextval('change_display_seq'), $1, $2, $3, $4, $5, $6, $7)
       RETURNING *
     )
     SELECT i.id, i.display_id, i.product_id, p.name AS product_name,
            i.change_type, i.change_type_auto, i.description, i.status, i.risk, i.owner,
            i.target_markets, i.analysis_error, i.created_at
     FROM inserted i
     JOIN products p ON p.id = i.product_id`,
    [
      input.productId,
      input.changeType,
      input.changeTypeAuto,
      input.description,
      input.owner ?? null,
      ANALYSING,
      input.targetMarkets ?? ["US", "EU"],
    ],
  );
  return res.rows[0];
}

/** Hides a change request from lists/dashboard. The record, report and audit trail are kept. */
export async function archiveChange(changeId: string): Promise<void> {
  await query(
    "UPDATE changes SET archived_at = now(), updated_at = now() WHERE id = $1 AND archived_at IS NULL",
    [changeId],
  );
}

export async function updateChangeStatus(
  changeId: string,
  status: string,
): Promise<void> {
  await query(
    "UPDATE changes SET status = $2, updated_at = now() WHERE id = $1",
    [changeId, status],
  );
}

export async function updateChangeType(
  changeId: string,
  changeType: string,
): Promise<void> {
  await query(
    "UPDATE changes SET change_type = $2, updated_at = now() WHERE id = $1",
    [changeId, changeType],
  );
}

export async function updateChangeStatusAndRisk(
  changeId: string,
  status: string,
  risk: RiskLevel,
): Promise<void> {
  await query(
    "UPDATE changes SET status = $2, risk = $3, analysis_error = NULL, updated_at = now() WHERE id = $1",
    [changeId, status, risk],
  );
}

export async function markAnalysing(changeId: string): Promise<void> {
  await query(
    "UPDATE changes SET status = $2, analysis_error = NULL, updated_at = now() WHERE id = $1",
    [changeId, ANALYSING],
  );
}

export async function markAnalysisFailed(
  changeId: string,
  error: string,
  fallbackStatus?: string,
): Promise<void> {
  await query(
    "UPDATE changes SET status = $2, analysis_error = $3, updated_at = now() WHERE id = $1",
    [changeId, fallbackStatus ?? ANALYSIS_FAILED, error.slice(0, 2000)],
  );
}
