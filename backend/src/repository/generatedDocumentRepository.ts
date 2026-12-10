import { query } from "../db.js";

export interface GeneratedDocRow {
  id: string;
  change_id: string;
  doc_type: string;
  version: number;
  title: string;
  content: string;
  origin: "ai-generated" | "edited";
  block_hashes: Record<string, string>;
  report_id: string | null;
  created_at: string;
}

/** Version metadata (no content) for every generated document of a change. */
export async function listDocVersions(
  changeId: string,
): Promise<Omit<GeneratedDocRow, "content">[]> {
  const res = await query<Omit<GeneratedDocRow, "content">>(
    `SELECT id, change_id, doc_type, version, title, origin, block_hashes, report_id, created_at
       FROM generated_documents WHERE change_id = $1 ORDER BY doc_type, version`,
    [changeId],
  );
  return res.rows;
}

export async function getDocVersion(
  changeId: string,
  docType: string,
  version?: number,
): Promise<GeneratedDocRow | null> {
  const res = version
    ? await query<GeneratedDocRow>(
        "SELECT * FROM generated_documents WHERE change_id = $1 AND doc_type = $2 AND version = $3",
        [changeId, docType, version],
      )
    : await query<GeneratedDocRow>(
        "SELECT * FROM generated_documents WHERE change_id = $1 AND doc_type = $2 ORDER BY version DESC LIMIT 1",
        [changeId, docType],
      );
  return res.rows[0] ?? null;
}

/** Saves the next version (version number is computed in the same statement). */
export async function insertDocVersion(input: {
  changeId: string;
  docType: string;
  title: string;
  content: string;
  origin: "ai-generated" | "edited";
  blockHashes: Record<string, string>;
  reportId: string | null;
}): Promise<GeneratedDocRow> {
  const res = await query<GeneratedDocRow>(
    `INSERT INTO generated_documents (change_id, doc_type, version, title, content, origin, block_hashes, report_id)
     SELECT $1, $2, COALESCE(MAX(version), 0) + 1, $3, $4, $5, $6, $7
       FROM generated_documents WHERE change_id = $1 AND doc_type = $2
     RETURNING *`,
    [
      input.changeId,
      input.docType,
      input.title,
      input.content,
      input.origin,
      JSON.stringify(input.blockHashes),
      input.reportId,
    ],
  );
  return res.rows[0];
}
