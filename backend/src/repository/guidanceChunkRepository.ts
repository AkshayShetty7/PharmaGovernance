import { db, query, withTransaction, type Queryable } from "../db.js";
import type { GuidanceChunk } from "../types.js";

interface GuidanceChunkRow {
  id: string;
  source_doc: string;
  chunk_text: string;
  version: string | null;
  distance: number;
}

export async function deleteChunksForSourceDoc(
  sourceDoc: string,
  conn: Queryable = db,
): Promise<void> {
  await conn.query("DELETE FROM guidance_chunks WHERE source_doc = $1", [
    sourceDoc,
  ]);
}

export async function insertGuidanceChunk(
  input: {
    sourceDoc: string;
    jurisdiction?: string;
    version?: string;
    chunkIndex: number;
    chunkText: string;
    embedding: number[];
  },
  conn: Queryable = db,
): Promise<void> {
  await conn.query(
    `INSERT INTO guidance_chunks (source_doc, jurisdiction, version, chunk_index, chunk_text, embedding)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      input.sourceDoc,
      input.jurisdiction ?? null,
      input.version ?? null,
      input.chunkIndex,
      input.chunkText,
      `[${input.embedding.join(",")}]`,
    ],
  );
}

export async function searchGuidanceChunks(
  queryEmbedding: number[],
  topK = 5,
  jurisdictions?: string[],
): Promise<GuidanceChunk[]> {
  const vectorLiteral = `[${queryEmbedding.join(",")}]`;
  const res = jurisdictions?.length
    ? await withTransaction(async (client) => {
        await client.query("SET LOCAL hnsw.ef_search = 200");
        return client.query<GuidanceChunkRow>(
          `SELECT id, source_doc, chunk_text, version, embedding <=> $1 AS distance
           FROM guidance_chunks
           WHERE jurisdiction = ANY($3)
           ORDER BY embedding <=> $1
           LIMIT $2`,
          [vectorLiteral, topK, jurisdictions],
        );
      })
    : await query<GuidanceChunkRow>(
        `SELECT id, source_doc, chunk_text, version, embedding <=> $1 AS distance
         FROM guidance_chunks
         ORDER BY embedding <=> $1
         LIMIT $2`,
        [vectorLiteral, topK],
      );
  return res.rows.map((row) => ({
    id: row.id,
    sourceDoc: row.source_doc,
    chunkText: row.chunk_text,
    version: row.version ?? "",
    score: 1 - row.distance,
  }));
}
