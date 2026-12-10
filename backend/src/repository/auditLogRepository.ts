import { db, query, type Queryable } from "../db.js";

export async function logAuditEvent(input: {
  changeId?: string | null;
  source: string;
  dataVersion?: string;
  detail?: Record<string, unknown>;
}, conn: Queryable = db): Promise<void> {
  await conn.query(
    `INSERT INTO audit_log (change_id, source, data_version, detail)
     VALUES ($1, $2, $3, $4)`,
    [input.changeId ?? null, input.source, input.dataVersion ?? null, JSON.stringify(input.detail ?? {})]
  );
}

/** ITEM_EDITED events for one record (e.g. a regulator query), oldest first. */
export async function listItemEditEvents(
  source: string,
  recordId: string,
): Promise<{ itemId?: string; n?: number; previous?: Record<string, unknown> }[]> {
  const res = await query(
    `SELECT detail FROM audit_log
      WHERE source = $1 AND detail->>'queryId' = $2 AND detail->>'event' = 'ITEM_EDITED'
      ORDER BY created_at ASC`,
    [source, recordId]
  );
  return res.rows.map((r) => (r.detail ?? {}) as { itemId?: string; n?: number; previous?: Record<string, unknown> });
}

export async function listAuditEventsForChange(changeId: string) {
  const res = await query(
    `SELECT * FROM audit_log WHERE change_id = $1 ORDER BY created_at ASC`,
    [changeId]
  );
  return res.rows;
}
