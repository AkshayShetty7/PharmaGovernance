import { createHash } from "node:crypto";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import {
  createFolder,
  deleteDocument,
  deleteFolder,
  getDocumentFile,
  getDocumentFolderId,
  getFolder,
  replaceDocumentFile,
  insertDocument,
  listDocuments,
  listFolders,
  updateFolder,
  type KbDocument,
} from "../repository/knowledgeBaseRepository.js";
import { getIndexJob, startIndexing, subscribeToIndexJob, type IndexJob } from "../services/kbIndexService.js";
import { askFolder, type ChatStreamEvent } from "../services/kbChatService.js";
import { ACCEPTED_EXTENSIONS } from "../utils/documentText.js";
import { AppError, ConflictError, ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (req: Request, name: string) => {
  const v = String(req.params[name]);
  if (!UUID.test(v)) throw new ValidationError(`Invalid ${name}`);
  return v;
};
type Handler = (req: Request, res: Response) => Promise<void>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".rtf": "application/rtf",
  ".odt": "application/vnd.oasis.opendocument.text",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};
const KIND: Record<string, string> = {
  ".pdf": "pdf", ".docx": "docx", ".doc": "doc", ".rtf": "rtf", ".odt": "odt",
  ".pptx": "pptx", ".xlsx": "xlsx", ".csv": "text", ".txt": "text", ".md": "text",
};

/** Busboy hands multipart file names over as latin1; recover UTF-8 names (e.g. "Prüfplan.pdf"). */
function fileNameOf(raw: string): string {
  const base = path.basename(raw.replace(/\\/g, "/"));
  const utf8 = Buffer.from(base, "latin1").toString("utf8");
  return (/[^\u0000-ÿ]/.test(base) || utf8.includes("�") ? base : utf8).slice(0, 255);
}

function signatureOk(kind: string, buf: Buffer): boolean {
  const head = buf.subarray(0, 8);
  if (kind === "pdf") return head.subarray(0, 5).toString("latin1") === "%PDF-";
  if (["docx", "xlsx", "pptx", "odt"].includes(kind)) return head[0] === 0x50 && head[1] === 0x4b;
  if (kind === "doc") return head.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  if (kind === "rtf") return head.subarray(0, 5).toString("latin1") === "{\\rtf";
  return !buf.subarray(0, 8192).includes(0);
}

// ------------------------------------------------------------ folders

export const getFolders = wrap(async (_req, res) => {
  res.json(await listFolders());
});

export const postFolder = wrap(async (req, res) => {
  res.status(201).json(await createFolder(req.body));
});

export const getOneFolder = wrap(async (req, res) => {
  const folderId = id(req, "folderId");
  const [folder, documents] = await Promise.all([getFolder(folderId), listDocuments(folderId)]);
  res.json({ folder, documents, job: getIndexJob(folderId) });
});

export const patchFolder = wrap(async (req, res) => {
  res.json(await updateFolder(id(req, "folderId"), req.body));
});

export const removeFolder = wrap(async (req, res) => {
  const folderId = id(req, "folderId");
  if (getIndexJob(folderId)?.status === "running") throw new ValidationError("Wait for indexing to finish before deleting the folder.");
  await deleteFolder(folderId);
  res.status(204).end();
});

// ------------------------------------------------------------ documents

export const postDocuments = wrap(async (req, res) => {
  const folderId = id(req, "folderId");
  await getFolder(folderId);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw new ValidationError("Attach at least one file.");
  const added: KbDocument[] = [];
  const skipped: { fileName: string; reason: string }[] = [];
  for (const f of files) {
    const fileName = fileNameOf(f.originalname);
    const ext = path.extname(fileName).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      skipped.push({ fileName, reason: `Unsupported type. Accepted: ${ACCEPTED_EXTENSIONS.join(", ")}` });
      continue;
    }
    if (!f.size) {
      skipped.push({ fileName, reason: "Empty file" });
      continue;
    }
    if (!signatureOk(KIND[ext], f.buffer)) {
      skipped.push({ fileName, reason: "File contents don't match its extension" });
      continue;
    }
    const doc = await insertDocument({
      folderId,
      fileName,
      fileKind: KIND[ext],
      mimeType: MIME[ext],
      sizeBytes: f.size,
      fileHash: createHash("sha256").update(f.buffer).digest("hex"),
      content: f.buffer,
    });
    if (doc) added.push(doc);
    else skipped.push({ fileName, reason: "Already in this folder" });
  }
  res.status(201).json({ added, skipped });
});

/** Re-upload: replaces one document's file with a new version. It stays 'pending' until re-indexed. */
export const putDocumentFile = wrap(async (req, res) => {
  const documentId = id(req, "documentId");
  const f = (req.files as Express.Multer.File[] | undefined)?.[0];
  if (!f) throw new ValidationError("Attach the new file.");
  const fileName = fileNameOf(f.originalname);
  const ext = path.extname(fileName).toLowerCase();
  if (!ACCEPTED_EXTENSIONS.includes(ext)) throw new ValidationError(`Unsupported type. Accepted: ${ACCEPTED_EXTENSIONS.join(", ")}`);
  if (!f.size) throw new ValidationError("The file is empty.");
  if (!signatureOk(KIND[ext], f.buffer)) throw new ValidationError("File contents don't match its extension.");
  const folderId = await getDocumentFolderId(documentId);
  if (getIndexJob(folderId)?.status === "running") throw new ConflictError("This folder is being indexed. Wait for it to finish, then re-upload.");
  const document = await replaceDocumentFile(documentId, {
    fileName,
    fileKind: KIND[ext],
    mimeType: MIME[ext],
    sizeBytes: f.size,
    fileHash: createHash("sha256").update(f.buffer).digest("hex"),
    content: f.buffer,
  });
  res.json({ document });
});

/** Re-index one document (e.g. after a failure, or to refresh it). */
export const postDocumentIndex = wrap(async (req, res) => {
  const documentId = id(req, "documentId");
  const job = await startIndexing(await getDocumentFolderId(documentId), { documentIds: [documentId] });
  res.status(202).json(job);
});

export const removeDocument = wrap(async (req, res) => {
  await deleteDocument(id(req, "documentId"));
  res.status(204).end();
});

/** Streams the original file; `?download=1` forces a download instead of opening it. */
export const getDocumentContent = wrap(async (req, res) => {
  const file = await getDocumentFile(id(req, "documentId"));
  const disposition = req.query.download ? "attachment" : "inline";
  // The browser's PDF viewer needs to run in this tab: drop helmet's CSP for this response only.
  res.removeHeader("Content-Security-Policy");
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("Content-Length", String(file.content.length));
  res.setHeader(
    "Content-Disposition",
    `${disposition}; filename="${file.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );
  res.setHeader("Cache-Control", "private, max-age=300");
  res.end(file.content);
});

// ------------------------------------------------------------ indexing

export const postIndex = wrap(async (req, res) => {
  const job = await startIndexing(id(req, "folderId"), { reindexAll: req.body?.reindexAll === true });
  res.status(202).json(job);
});

function openSse(res: Response): (event: string, data: unknown) => void {
  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  return (event, data) => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

/** Live indexing progress (Server-Sent Events): `snapshot` first, then `update` until done. */
export function getIndexEvents(req: Request, res: Response, next: NextFunction): void {
  let folderId: string;
  try {
    folderId = id(req, "folderId");
  } catch (err) {
    next(err);
    return;
  }
  const send = openSse(res);
  const job = getIndexJob(folderId);
  send("snapshot", job);
  if (!job || job.status !== "running") {
    res.end();
    return;
  }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  };
  const unsubscribe = subscribeToIndexJob(folderId, (j: IndexJob) => {
    send("update", j);
    if (j.status !== "running") close();
  });
  const heartbeat = setInterval(() => !res.writableEnded && res.write(": keep-alive\n\n"), 15_000);
  req.on("close", close);
}

// ------------------------------------------------------------ assistant (not saved)

/**
 * Ask a question about one folder. Nothing is stored: the browser sends the recent turns of the
 * current chat as `history`. The response is a Server-Sent Events stream
 * (status → sources → delta… → done | error). Closing the connection stops generation.
 */
export async function postChat(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    // Validate before switching to a stream, so plain errors come back as JSON.
    const folder = await getFolder(req.body.folderId);
    if (!folder.indexedCount) throw new ValidationError(`"${folder.name}" has no indexed documents yet. Index the folder first.`);
  } catch (err) {
    next(err);
    return;
  }

  const send = openSse(res);
  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) abort.abort();
  });
  const heartbeat = setInterval(() => !res.writableEnded && res.write(": keep-alive\n\n"), 15_000);
  try {
    await askFolder(
      { folderId: req.body.folderId, content: req.body.content, history: req.body.history ?? [] },
      (e: ChatStreamEvent) => send(e.type, e),
      abort.signal,
    );
  } catch (err) {
    const message = err instanceof AppError && err.expose ? err.message : "Something went wrong while answering.";
    if (!(err instanceof AppError) || err.statusCode >= 500) logger.error("KB chat failed", err);
    send("error", { type: "error", error: message });
  } finally {
    clearInterval(heartbeat);
    if (!res.writableEnded) res.end();
  }
}
