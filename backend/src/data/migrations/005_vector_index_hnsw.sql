DROP INDEX IF EXISTS idx_guidance_chunks_embedding;

DO $$
BEGIN
  CREATE INDEX IF NOT EXISTS idx_guidance_chunks_embedding_hnsw
    ON guidance_chunks USING hnsw (embedding vector_cosine_ops);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'HNSW not available (pgvector < 0.5.0?): %. Using exact search without an index.', SQLERRM;
END
$$;

ANALYZE guidance_chunks;
