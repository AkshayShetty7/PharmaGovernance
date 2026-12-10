import { query } from "../db.js";
import type { RegulatorySnapshot } from "../types.js";

interface RegulatorySnapshotRow {
  id: string;
  product_id: string;
  source: string;
  payload: Record<string, unknown>;
  fetched_at: string;
}

function toSnapshot(row: RegulatorySnapshotRow): RegulatorySnapshot {
  return {
    id: row.id,
    productId: row.product_id,
    source: row.source as RegulatorySnapshot["source"],
    payload: row.payload,
    fetchedAt: row.fetched_at,
  };
}

export async function saveRegulatorySnapshot(
  productId: string,
  source: RegulatorySnapshot["source"],
  payload: Record<string, unknown>,
): Promise<RegulatorySnapshot> {
  const res = await query<RegulatorySnapshotRow>(
    `INSERT INTO regulatory_snapshots (product_id, source, payload)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [productId, source, JSON.stringify(payload)],
  );
  return toSnapshot(res.rows[0]);
}

export async function listSnapshotsForProduct(
  productId: string,
): Promise<RegulatorySnapshot[]> {
  const res = await query<RegulatorySnapshotRow>(
    `SELECT * FROM regulatory_snapshots WHERE product_id = $1 ORDER BY fetched_at DESC`,
    [productId],
  );
  return res.rows.map(toSnapshot);
}
