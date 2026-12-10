CREATE TABLE IF NOT EXISTS guidance_documents (
  source_doc TEXT PRIMARY KEY,     -- file name without extension, matches guidance_chunks.source_doc
  jurisdiction TEXT,
  file_hash TEXT NOT NULL,         -- sha256 of the PDF's bytes
  chunk_count INT NOT NULL DEFAULT 0,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
