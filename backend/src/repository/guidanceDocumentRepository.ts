import { query } from "../db.js";

export interface GuidanceDocumentRow {
  source_doc: string;
  jurisdiction: string | null;
  file_hash: string;
  chunk_count: number;
  ingested_at: string;
}

export async function listTrackedDocuments(): Promise<GuidanceDocumentRow[]> {
  const res = await query<GuidanceDocumentRow>(
    "SELECT * FROM guidance_documents",
  );
  return res.rows;
}

export async function upsertTrackedDocument(input: {
  sourceDoc: string;
  jurisdiction: string;
  fileHash: string;
  chunkCount: number;
}): Promise<void> {
  await query(
    `INSERT INTO guidance_documents (source_doc, jurisdiction, file_hash, chunk_count, ingested_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (source_doc)
     DO UPDATE SET jurisdiction = EXCLUDED.jurisdiction,
                   file_hash = EXCLUDED.file_hash,
                   chunk_count = EXCLUDED.chunk_count,
                   ingested_at = now()`,
    [input.sourceDoc, input.jurisdiction, input.fileHash, input.chunkCount],
  );
}

export async function deleteTrackedDocument(sourceDoc: string): Promise<void> {
  await query("DELETE FROM guidance_documents WHERE source_doc = $1", [
    sourceDoc,
  ]);
}
