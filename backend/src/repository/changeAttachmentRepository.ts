import { db, query, type Queryable } from "../db.js";

export interface ChangeAttachment {
  id: string;
  changeId: string;
  fileName: string;
  fileKind: string;
  sizeBytes: number;
  fileHash: string;
  textTruncated: boolean;
  createdAt: string;
}

interface ChangeAttachmentRow {
  id: string;
  change_id: string;
  file_name: string;
  file_kind: string;
  size_bytes: number;
  file_hash: string;
  text_truncated: boolean;
  created_at: string;
}

function toAttachment(row: ChangeAttachmentRow): ChangeAttachment {
  return {
    id: row.id,
    changeId: row.change_id,
    fileName: row.file_name,
    fileKind: row.file_kind,
    sizeBytes: row.size_bytes,
    fileHash: row.file_hash,
    textTruncated: row.text_truncated,
    createdAt: row.created_at,
  };
}

export async function insertChangeAttachment(
  input: {
    changeId: string;
    fileName: string;
    fileKind: string;
    sizeBytes: number;
    fileHash: string;
    extractedText: string;
    textTruncated: boolean;
  },
  conn: Queryable = db,
): Promise<ChangeAttachment> {
  const res = await conn.query<ChangeAttachmentRow>(
    `INSERT INTO change_attachments
       (change_id, file_name, file_kind, size_bytes, file_hash, extracted_text, text_truncated)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, change_id, file_name, file_kind, size_bytes, file_hash, text_truncated, created_at`,
    [
      input.changeId,
      input.fileName,
      input.fileKind,
      input.sizeBytes,
      input.fileHash,
      input.extractedText,
      input.textTruncated,
    ],
  );
  return toAttachment(res.rows[0]);
}

export async function listAttachmentsForChange(
  changeId: string,
): Promise<ChangeAttachment[]> {
  const res = await query<ChangeAttachmentRow>(
    `SELECT id, change_id, file_name, file_kind, size_bytes, file_hash, text_truncated, created_at
     FROM change_attachments WHERE change_id = $1 ORDER BY created_at ASC`,
    [changeId],
  );
  return res.rows.map(toAttachment);
}

export async function listAttachmentTextsForChange(
  changeId: string,
): Promise<
  {
    fileName: string;
    kind: string;
    sizeBytes: number;
    fileHash: string;
    text: string;
    truncated: boolean;
  }[]
> {
  const res = await query<ChangeAttachmentRow & { extracted_text: string }>(
    `SELECT id, change_id, file_name, file_kind, size_bytes, file_hash, text_truncated, extracted_text, created_at
     FROM change_attachments WHERE change_id = $1 ORDER BY created_at ASC`,
    [changeId],
  );
  return res.rows.map((r) => ({
    fileName: r.file_name,
    kind: r.file_kind,
    sizeBytes: r.size_bytes,
    fileHash: r.file_hash,
    text: r.extracted_text,
    truncated: r.text_truncated,
  }));
}
