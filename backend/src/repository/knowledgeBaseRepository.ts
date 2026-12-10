import { query, withTransaction } from "../db.js";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors.js";

// ---------------------------------------------------------------- types

export type KbDocStatus = "pending" | "indexing" | "indexed" | "failed";

export interface KbFolder {
  id: string;
  name: string;
  description: string | null;
  productId: string | null;
  productName: string | null;
  documentCount: number;
  indexedCount: number;
  pendingCount: number;
  failedCount: number;
  chunkCount: number;
  totalBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface KbDocument {
  id: string;
  folderId: string;
  fileName: string;
  fileKind: string;
  mimeType: string;
  sizeBytes: number;
  status: KbDocStatus;
  error: string | null;
  pageCount: number | null;
  chunkCount: number;
  textTruncated: boolean;
  createdAt: string;
  indexedAt: string | null;
}

export interface KbCitation {
  n: number;
  chunkId: string;
  documentId: string;
  fileName: string;
  page: number | null;
  excerpt: string;
  score: number;
}

const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === "23505";
const vec = (v: number[]) => `[${v.join(",")}]`;

// ---------------------------------------------------------------- folders

const FOLDER_SELECT = `
  SELECT f.id, f.name, f.description, f.product_id, p.name AS product_name, f.created_at, f.updated_at,
         COUNT(d.id)::int AS document_count,
         COUNT(d.id) FILTER (WHERE d.status = 'indexed')::int AS indexed_count,
         COUNT(d.id) FILTER (WHERE d.status IN ('pending', 'indexing'))::int AS pending_count,
         COUNT(d.id) FILTER (WHERE d.status = 'failed')::int AS failed_count,
         COALESCE(SUM(d.chunk_count), 0)::int AS chunk_count,
         COALESCE(SUM(d.size_bytes), 0)::bigint AS total_bytes
  FROM kb_folders f
  LEFT JOIN products p ON p.id = f.product_id
  LEFT JOIN kb_documents d ON d.folder_id = f.id`;

function mapFolder(r: any): KbFolder {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    productId: r.product_id,
    productName: r.product_name,
    documentCount: r.document_count,
    indexedCount: r.indexed_count,
    pendingCount: r.pending_count,
    failedCount: r.failed_count,
    chunkCount: r.chunk_count,
    totalBytes: Number(r.total_bytes),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listFolders(): Promise<KbFolder[]> {
  const res = await query(`${FOLDER_SELECT} GROUP BY f.id, p.name ORDER BY lower(f.name)`);
  return res.rows.map(mapFolder);
}

export async function getFolder(id: string): Promise<KbFolder> {
  const res = await query(`${FOLDER_SELECT} WHERE f.id = $1 GROUP BY f.id, p.name`, [id]);
  if (!res.rows[0]) throw new NotFoundError("Folder not found");
  return mapFolder(res.rows[0]);
}

export async function createFolder(input: { name: string; description?: string | null; productId?: string | null }): Promise<KbFolder> {
  try {
    const res = await query<{ id: string }>(
      `INSERT INTO kb_folders (name, description, product_id) VALUES ($1, $2, $3) RETURNING id`,
      [input.name, input.description || null, input.productId || null],
    );
    return getFolder(res.rows[0].id);
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError(`A folder named "${input.name}" already exists.`);
    if ((err as { code?: string })?.code === "23503") throw new ValidationError("The selected product does not exist.");
    throw err;
  }
}

export async function updateFolder(
  id: string,
  patch: { name?: string; description?: string | null; productId?: string | null },
): Promise<KbFolder> {
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (patch.name !== undefined) vals.push(patch.name), sets.push(`name = $${vals.length}`);
  if (patch.description !== undefined) vals.push(patch.description || null), sets.push(`description = $${vals.length}`);
  if (patch.productId !== undefined) vals.push(patch.productId || null), sets.push(`product_id = $${vals.length}`);
  if (!sets.length) return getFolder(id);
  vals.push(id);
  try {
    const res = await query(`UPDATE kb_folders SET ${sets.join(", ")}, updated_at = now() WHERE id = $${vals.length}`, vals);
    if (!res.rowCount) throw new NotFoundError("Folder not found");
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError(`A folder named "${patch.name}" already exists.`);
    throw err;
  }
  return getFolder(id);
}

export async function deleteFolder(id: string): Promise<void> {
  const res = await query("DELETE FROM kb_folders WHERE id = $1", [id]);
  if (!res.rowCount) throw new NotFoundError("Folder not found");
}

// ---------------------------------------------------------------- documents

const DOC_COLS = `id, folder_id, file_name, file_kind, mime_type, size_bytes, status, error, page_count,
                  chunk_count, text_truncated, created_at, indexed_at`;

function mapDoc(r: any): KbDocument {
  return {
    id: r.id,
    folderId: r.folder_id,
    fileName: r.file_name,
    fileKind: r.file_kind,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    status: r.status,
    error: r.error,
    pageCount: r.page_count,
    chunkCount: r.chunk_count,
    textTruncated: r.text_truncated,
    createdAt: r.created_at,
    indexedAt: r.indexed_at,
  };
}

export async function listDocuments(folderId: string): Promise<KbDocument[]> {
  const res = await query(`SELECT ${DOC_COLS} FROM kb_documents WHERE folder_id = $1 ORDER BY lower(file_name)`, [folderId]);
  return res.rows.map(mapDoc);
}

/** Inserts a document as 'pending'. Returns null when the same file is already in the folder. */
export async function insertDocument(input: {
  folderId: string;
  fileName: string;
  fileKind: string;
  mimeType: string;
  sizeBytes: number;
  fileHash: string;
  content: Buffer;
}): Promise<KbDocument | null> {
  const res = await query(
    `INSERT INTO kb_documents (folder_id, file_name, file_kind, mime_type, size_bytes, file_hash, content)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (folder_id, file_hash) DO NOTHING
     RETURNING ${DOC_COLS}`,
    [input.folderId, input.fileName, input.fileKind, input.mimeType, input.sizeBytes, input.fileHash, input.content],
  );
  if (res.rows[0]) await query("UPDATE kb_folders SET updated_at = now() WHERE id = $1", [input.folderId]);
  return res.rows[0] ? mapDoc(res.rows[0]) : null;
}

export async function getDocumentFile(id: string): Promise<{ fileName: string; mimeType: string; content: Buffer }> {
  const res = await query<{ file_name: string; mime_type: string; content: Buffer }>(
    "SELECT file_name, mime_type, content FROM kb_documents WHERE id = $1",
    [id],
  );
  if (!res.rows[0]) throw new NotFoundError("Document not found");
  return { fileName: res.rows[0].file_name, mimeType: res.rows[0].mime_type, content: res.rows[0].content };
}

export async function deleteDocument(id: string): Promise<{ folderId: string }> {
  const res = await query<{ folder_id: string; status: string }>("SELECT folder_id, status FROM kb_documents WHERE id = $1", [id]);
  if (!res.rows[0]) throw new NotFoundError("Document not found");
  if (res.rows[0].status === "indexing") throw new ConflictError("This document is being indexed. Wait for indexing to finish.");
  await query("DELETE FROM kb_documents WHERE id = $1", [id]);
  return { folderId: res.rows[0].folder_id };
}

/** Documents waiting for indexing (pending or failed), with their bytes. Marks them 'indexing'. */
export async function claimDocumentsForIndexing(
  folderId: string,
  opts: { reindexAll?: boolean; documentIds?: string[] } = {},
): Promise<{ id: string; fileName: string; fileKind: string; sizeBytes: number; content: Buffer }[]> {
  // Specific documents (re-index one) can be in any state except 'indexing'.
  const statuses = opts.reindexAll || opts.documentIds?.length ? ["pending", "failed", "indexed"] : ["pending", "failed"];
  const res = await query<{ id: string; file_name: string; file_kind: string; size_bytes: number; content: Buffer }>(
    `UPDATE kb_documents SET status = 'indexing', error = NULL
     WHERE folder_id = $1 AND status = ANY($2) AND ($3::uuid[] IS NULL OR id = ANY($3))
     RETURNING id, file_name, file_kind, size_bytes, content`,
    [folderId, statuses, opts.documentIds?.length ? opts.documentIds : null],
  );
  return res.rows
    .map((r) => ({ id: r.id, fileName: r.file_name, fileKind: r.file_kind, sizeBytes: r.size_bytes, content: r.content }))
    .sort((a, b) => a.fileName.localeCompare(b.fileName));
}

/** Replaces a document's file (re-upload). It goes back to 'pending' until it is indexed again. */
export async function replaceDocumentFile(
  id: string,
  input: { fileName: string; fileKind: string; mimeType: string; sizeBytes: number; fileHash: string; content: Buffer },
): Promise<KbDocument> {
  const cur = await query<{ folder_id: string; status: string }>("SELECT folder_id, status FROM kb_documents WHERE id = $1", [id]);
  if (!cur.rows[0]) throw new NotFoundError("Document not found");
  if (cur.rows[0].status === "indexing") throw new ConflictError("This document is being indexed. Wait for indexing to finish.");
  try {
    const res = await query(
      `UPDATE kb_documents
       SET file_name = $2, file_kind = $3, mime_type = $4, size_bytes = $5, file_hash = $6, content = $7,
           status = 'pending', error = NULL, page_count = NULL, chunk_count = 0, text_truncated = false
           -- indexed_at is kept: a set value marks a re-uploaded document (UI shows "Re-index", not "Index")
       WHERE id = $1
       RETURNING ${DOC_COLS}`,
      [id, input.fileName, input.fileKind, input.mimeType, input.sizeBytes, input.fileHash, input.content],
    );
    await query("UPDATE kb_folders SET updated_at = now() WHERE id = $1", [cur.rows[0].folder_id]);
    return mapDoc(res.rows[0]);
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("This exact file is already another document in this folder.");
    throw err;
  }
}

export async function getDocumentFolderId(id: string): Promise<string> {
  const res = await query<{ folder_id: string }>("SELECT folder_id FROM kb_documents WHERE id = $1", [id]);
  if (!res.rows[0]) throw new NotFoundError("Document not found");
  return res.rows[0].folder_id;
}

export async function markDocumentFailed(id: string, error: string): Promise<void> {
  await query("UPDATE kb_documents SET status = 'failed', error = $2 WHERE id = $1", [id, error.slice(0, 1000)]);
}

/** Startup recovery: an index run interrupted by a restart leaves rows in 'indexing'. */
export async function resetInterruptedIndexing(): Promise<number> {
  const res = await query("UPDATE kb_documents SET status = 'pending' WHERE status = 'indexing'");
  return res.rowCount ?? 0;
}

/** Replaces a document's chunks in one transaction and marks it indexed. */
export async function storeDocumentChunks(
  documentId: string,
  folderId: string,
  chunks: { text: string; page: number | null; embedding: number[] }[],
  meta: { pageCount: number | null; textTruncated: boolean },
): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.query("DELETE FROM kb_chunks WHERE document_id = $1", [documentId]);
    const BATCH = 50;
    for (let i = 0; i < chunks.length; i += BATCH) {
      const slice = chunks.slice(i, i + BATCH);
      const values: unknown[] = [];
      const tuples = slice.map((c, k) => {
        values.push(documentId, folderId, i + k, c.page, c.text, vec(c.embedding));
        const b = values.length - 6;
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6})`;
      });
      await tx.query(
        `INSERT INTO kb_chunks (document_id, folder_id, chunk_index, page_number, chunk_text, embedding) VALUES ${tuples.join(",")}`,
        values,
      );
    }
    await tx.query(
      `UPDATE kb_documents SET status = 'indexed', error = NULL, chunk_count = $2, page_count = $3,
              text_truncated = $4, indexed_at = now() WHERE id = $1`,
      [documentId, chunks.length, meta.pageCount, meta.textTruncated],
    );
  });
}

// ---------------------------------------------------------------- retrieval

export interface KbHit {
  chunkId: string;
  documentId: string;
  fileName: string;
  page: number | null;
  chunkIndex: number;
  text: string;
  score: number;
}

/**
 * Hybrid search inside one folder: exact cosine similarity over the folder's chunks,
 * fused (reciprocal rank) with Postgres full-text rank so document numbers,
 * standard names and exact terms are found even when embeddings miss them.
 */
export async function searchFolder(folderId: string, queryText: string, queryEmbedding: number[], topK = 8): Promise<KbHit[]> {
  const POOL = Math.max(topK * 3, 20);
  const [semantic, lexical] = await Promise.all([
    // "+ 0" keeps the planner from using the global HNSW index (which would post-filter
    // by folder and can return too few rows); a folder's chunks are searched exactly.
    query<any>(
      `SELECT c.id, c.document_id, d.file_name, c.page_number, c.chunk_index, c.chunk_text,
              1 - (c.embedding <=> $2) AS sim
       FROM kb_chunks c JOIN kb_documents d ON d.id = c.document_id
       WHERE c.folder_id = $1 AND d.status = 'indexed'
       ORDER BY (c.embedding <=> $2) + 0
       LIMIT $3`,
      [folderId, vec(queryEmbedding), POOL],
    ),
    query<any>(
      `SELECT c.id, c.document_id, d.file_name, c.page_number, c.chunk_index, c.chunk_text,
              ts_rank_cd(to_tsvector('english', c.chunk_text), q) AS rank
       FROM kb_chunks c JOIN kb_documents d ON d.id = c.document_id,
            websearch_to_tsquery('english', $2) q
       WHERE c.folder_id = $1 AND d.status = 'indexed' AND to_tsvector('english', c.chunk_text) @@ q
       ORDER BY rank DESC
       LIMIT $3`,
      [folderId, queryText.slice(0, 500), POOL],
    ).catch(() => ({ rows: [] as any[] })),
  ]);

  const K = 60;
  const fused = new Map<string, { row: any; score: number; sim: number }>();
  semantic.rows.forEach((r, i) => fused.set(r.id, { row: r, score: 1 / (K + i + 1), sim: Number(r.sim) }));
  lexical.rows.forEach((r, i) => {
    const hit = fused.get(r.id);
    if (hit) hit.score += 1 / (K + i + 1);
    else fused.set(r.id, { row: r, score: 1 / (K + i + 1), sim: 0 });
  });
  return [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ row, sim }) => ({
      chunkId: row.id,
      documentId: row.document_id,
      fileName: row.file_name,
      page: row.page_number,
      chunkIndex: row.chunk_index,
      text: row.chunk_text,
      score: Math.round(sim * 1000) / 1000,
    }));
}
