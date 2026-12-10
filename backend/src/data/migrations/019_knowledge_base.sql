-- Knowledge Base: user folders of documents (e.g. one folder per device with its SOPs),
-- chunked + embedded for folder-scoped Q&A with citations. Re-runnable.
-- Assistant chats are not stored (see 020).

CREATE TABLE IF NOT EXISTS kb_folders (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  description TEXT,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL, -- optional link to a device
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_folders_name ON kb_folders (lower(name));

CREATE TABLE IF NOT EXISTS kb_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  folder_id UUID NOT NULL REFERENCES kb_folders(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_kind TEXT NOT NULL,            -- pdf | docx | xlsx | text | ...
  mime_type TEXT NOT NULL,
  size_bytes INT NOT NULL,
  file_hash TEXT NOT NULL,            -- sha256 of the original bytes
  content BYTEA NOT NULL,             -- original file, so citations can open the source
  status TEXT NOT NULL DEFAULT 'pending', -- pending | indexing | indexed | failed
  error TEXT,
  page_count INT,
  chunk_count INT NOT NULL DEFAULT 0,
  text_truncated BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  indexed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_kb_documents_folder ON kb_documents (folder_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_documents_folder_hash ON kb_documents (folder_id, file_hash);

CREATE TABLE IF NOT EXISTS kb_chunks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  document_id UUID NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
  folder_id UUID NOT NULL REFERENCES kb_folders(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL,
  page_number INT,                    -- 1-based PDF page; NULL for formats without pages
  chunk_text TEXT NOT NULL,
  embedding VECTOR(1536) NOT NULL     -- same model/dimension as guidance_chunks
);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_folder ON kb_chunks (folder_id);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_document ON kb_chunks (document_id);

DO $$
BEGIN
  CREATE INDEX IF NOT EXISTS idx_kb_chunks_embedding_hnsw
    ON kb_chunks USING hnsw (embedding vector_cosine_ops);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'HNSW not available (pgvector < 0.5.0?): %. Using exact search without an index.', SQLERRM;
END
$$;
