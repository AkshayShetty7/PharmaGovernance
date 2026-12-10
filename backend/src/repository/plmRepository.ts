import { query } from "../db.js";
import { NotFoundError } from "../utils/errors.js";
import type { PlmAffectedItem, PlmNoticeInput } from "../plm/plmConnector.js";

export interface PlmNoticeRow {
  id: string;
  source: string;
  external_id: string;
  title: string;
  description: string;
  reason: string | null;
  category: string | null;
  plm_state: string | null;
  requested_by: string | null;
  need_date: string | null;
  affected_items: PlmAffectedItem[];
  product_id: string | null;
  product_name: string | null;
  product_model: string | null;
  product_match: Record<string, unknown> | null;
  change_id: string | null;
  change_display_id: string | null;
  change_status: string | null;
  intake_status: "New" | "Starting" | "Linked" | "Failed";
  intake_error: string | null;
  received_at: string;
}

const SELECT = `
  SELECT n.id, n.source, n.external_id, n.title, n.description, n.reason, n.category, n.plm_state,
         n.requested_by, to_char(n.need_date, 'YYYY-MM-DD') AS need_date, n.affected_items,
         n.product_id, p.name AS product_name, p.model AS product_model, n.product_match,
         n.change_id, c.display_id AS change_display_id, c.status AS change_status,
         n.intake_status, n.intake_error, n.received_at
    FROM plm_change_notices n
    LEFT JOIN products p ON p.id = n.product_id
    LEFT JOIN changes c ON c.id = n.change_id
`;

export async function listNotices(limit = 200): Promise<PlmNoticeRow[]> {
  const res = await query<PlmNoticeRow>(
    `${SELECT} ORDER BY n.received_at DESC LIMIT $1`,
    [limit],
  );
  return res.rows;
}

export async function getNotice(id: string): Promise<PlmNoticeRow> {
  const res = await query<PlmNoticeRow>(`${SELECT} WHERE n.id = $1`, [id]);
  if (!res.rows[0]) throw new NotFoundError("PLM change notice not found");
  return res.rows[0];
}

export async function getNoticeForChange(
  changeId: string,
): Promise<PlmNoticeRow | null> {
  const res = await query<PlmNoticeRow>(
    `${SELECT} WHERE n.change_id = $1 ORDER BY n.received_at ASC LIMIT 1`,
    [changeId],
  );
  return res.rows[0] ?? null;
}

/** Inserts a notice; returns null if this PLM number was already received from this source. */
export async function insertNotice(
  source: string,
  n: PlmNoticeInput,
): Promise<string | null> {
  const res = await query<{ id: string }>(
    `INSERT INTO plm_change_notices
       (source, external_id, title, description, reason, category, plm_state, requested_by, need_date, affected_items, raw)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (source, external_id) DO NOTHING
     RETURNING id`,
    [
      source,
      n.externalId,
      n.title,
      n.description,
      n.reason ?? null,
      n.category ?? null,
      n.plmState ?? null,
      n.requestedBy ?? null,
      n.needDate || null,
      JSON.stringify(n.affectedItems ?? []),
      n.raw === undefined ? null : JSON.stringify(n.raw),
    ],
  );
  return res.rows[0]?.id ?? null;
}

export async function findNoticeId(
  source: string,
  externalId: string,
): Promise<string | null> {
  const res = await query<{ id: string }>(
    "SELECT id FROM plm_change_notices WHERE source = $1 AND external_id = $2",
    [source, externalId],
  );
  return res.rows[0]?.id ?? null;
}

export async function setNoticeProduct(
  id: string,
  productId: string | null,
  match: Record<string, unknown>,
): Promise<void> {
  await query(
    "UPDATE plm_change_notices SET product_id = $2, product_match = $3, updated_at = now() WHERE id = $1",
    [id, productId, JSON.stringify(match)],
  );
}

/**
 * Atomically claims a notice for assessment (only one caller wins).
 * `productId` overrides the auto-matched product when RA picks one.
 */
export async function claimNotice(
  id: string,
  productId?: string | null,
): Promise<boolean> {
  const res = await query(
    `UPDATE plm_change_notices
        SET intake_status = 'Starting', intake_error = NULL,
            product_id = COALESCE($2::uuid, product_id), updated_at = now()
      WHERE id = $1 AND change_id IS NULL AND intake_status IN ('New', 'Failed')`,
    [id, productId ?? null],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function markNoticeLinked(
  id: string,
  changeId: string,
): Promise<void> {
  await query(
    "UPDATE plm_change_notices SET change_id = $2, intake_status = 'Linked', intake_error = NULL, updated_at = now() WHERE id = $1",
    [id, changeId],
  );
}

export async function markNoticeFailed(
  id: string,
  error: string,
  status: "New" | "Failed" = "Failed",
): Promise<void> {
  await query(
    "UPDATE plm_change_notices SET intake_status = $2, intake_error = $3, updated_at = now() WHERE id = $1",
    [id, status, error.slice(0, 2000)],
  );
}
