CREATE TABLE IF NOT EXISTS change_attachments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  change_id UUID NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_kind TEXT NOT NULL,          -- pdf | docx | xlsx | text
  size_bytes INT NOT NULL,
  file_hash TEXT NOT NULL,          -- sha256 of the uploaded bytes
  extracted_text TEXT NOT NULL,
  text_truncated BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_change_attachments_change_id ON change_attachments(change_id);
