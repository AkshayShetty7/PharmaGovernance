import { withTransaction } from "../db.js";
import { embedBatch, embedText } from "../llm/openaiClient.js";
import { chunkText } from "./chunking.js";
import {
  deleteChunksForSourceDoc,
  insertGuidanceChunk,
  searchGuidanceChunks,
} from "../repository/guidanceChunkRepository.js";
import type { GuidanceChunk } from "../types.js";
import { logger } from "../utils/logger.js";

interface EmbeddedChunk {
  text: string;
  embedding: number[];
}

/** Chunks + embeds a guidance document's text (calls the embedding API). */
async function embedGuidanceText(
  sourceDoc: string,
  fullText: string,
): Promise<EmbeddedChunk[]> {
  const chunks = chunkText(fullText);
  logger.info(`Chunked ${sourceDoc} into ${chunks.length} chunks — embedding`);
  const embeddings = await embedBatch(chunks);
  return chunks.map((text, i) => ({ text, embedding: embeddings[i] }));
}

/**
 * Replaces a guidance document's chunks in one transaction, so a failure
 * half-way never leaves the document with only some of its chunks.
 */
async function storeGuidanceChunks(params: {
  sourceDoc: string;
  jurisdiction: string;
  version: string;
  chunks: EmbeddedChunk[];
}): Promise<number> {
  await withTransaction(async (tx) => {
    await deleteChunksForSourceDoc(params.sourceDoc, tx);
    for (let i = 0; i < params.chunks.length; i++) {
      await insertGuidanceChunk(
        {
          sourceDoc: params.sourceDoc,
          jurisdiction: params.jurisdiction,
          version: params.version,
          chunkIndex: i,
          chunkText: params.chunks[i].text,
          embedding: params.chunks[i].embedding,
        },
        tx,
      );
    }
  });
  return params.chunks.length;
}

export async function ingestGuidanceDocument(params: {
  sourceDoc: string;
  jurisdiction: string;
  version: string;
  fullText: string;
}): Promise<number> {
  const chunks = await embedGuidanceText(params.sourceDoc, params.fullText);
  return storeGuidanceChunks({ ...params, chunks });
}

export async function retrieveRelevantGuidance(
  queryText: string,
  topK = 5,
  jurisdictions?: string[],
): Promise<GuidanceChunk[]> {
  const queryEmbedding = await embedText(queryText);
  return searchGuidanceChunks(queryEmbedding, topK, jurisdictions);
}
