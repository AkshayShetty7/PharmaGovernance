import { embedBatch, embedText } from "../llm/openaiClient.js";
import { chunkText } from "./chunking.js";
import {
  searchProductDocumentChunks,
  type ProductDocumentChunk,
} from "../repository/productDossierRepository.js";

const EMBED_BATCH = 100;
const MAX_CHUNKS_PER_DOCUMENT = 1000;

export async function embedDocumentText(
  fullText: string,
): Promise<{ text: string; embedding: number[] }[]> {
  const chunks = chunkText(fullText).slice(0, MAX_CHUNKS_PER_DOCUMENT);
  const out: { text: string; embedding: number[] }[] = [];
  for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
    const slice = chunks.slice(i, i + EMBED_BATCH);
    const embeddings = await embedBatch(slice);
    slice.forEach((text, j) => out.push({ text, embedding: embeddings[j] }));
  }
  return out;
}

export async function retrieveRelevantProductDocs(
  productId: string,
  queryText: string,
  topK = 6,
): Promise<ProductDocumentChunk[]> {
  const embedding = await embedText(queryText);
  return searchProductDocumentChunks(productId, embedding, topK);
}
