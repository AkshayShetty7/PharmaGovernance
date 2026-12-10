import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { embedBatch } from "../llm/openaiClient.js";
import { chunkText } from "../ml/chunking.js";
import {
  claimDocumentsForIndexing,
  getFolder,
  markDocumentFailed,
  storeDocumentChunks,
} from "../repository/knowledgeBaseRepository.js";
import { extractDocumentText, MAX_DOSSIER_TEXT_CHARS } from "../utils/documentText.js";
import { pdfToPages } from "../utils/pdfText.js";
import { ConflictError, ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

/**
 * Folder indexing jobs: extract text → chunk → embed → store, one document at a time,
 * with a live progress snapshot pushed to subscribers (SSE). One job per folder at a time.
 * Job state lives in memory; document status is persisted in kb_documents, so a page
 * reload or server restart still shows what's indexed (interrupted rows are reset to
 * 'pending' on startup and can be indexed again).
 */

const CHUNK_CHARS = 1200;
const CHUNK_OVERLAP = 200;
const EMBED_BATCH = 50;
const KEEP_FINISHED_MS = 10 * 60_000;

export type FileStage = "queued" | "extracting" | "chunking" | "embedding" | "storing" | "done" | "failed";

export interface FileProgress {
  documentId: string;
  fileName: string;
  sizeBytes: number;
  stage: FileStage;
  /** 0–100 for this file. */
  percent: number;
  pages: number | null;
  chunks: number | null;
  embedded: number;
  error: string | null;
  ms: number | null;
}

export interface IndexJob {
  jobId: string;
  folderId: string;
  folderName: string;
  status: "running" | "done" | "failed";
  startedAt: string;
  finishedAt: string | null;
  files: FileProgress[];
  log: { at: string; message: string; level: "info" | "error" }[];
  totals: { files: number; done: number; failed: number; chunks: number; percent: number };
}

interface Entry {
  job: IndexJob;
  emitter: EventEmitter;
  timer: NodeJS.Timeout | null;
  cleanup: NodeJS.Timeout | null;
}

const jobs = new Map<string, Entry>(); // by folderId

function recompute(job: IndexJob): void {
  const done = job.files.filter((f) => f.stage === "done").length;
  const failed = job.files.filter((f) => f.stage === "failed").length;
  const chunks = job.files.reduce((n, f) => n + (f.stage === "done" ? f.chunks ?? 0 : 0), 0);
  const percent = job.files.length
    ? Math.round(job.files.reduce((n, f) => n + (f.stage === "failed" ? 100 : f.percent), 0) / job.files.length)
    : 100;
  job.totals = { files: job.files.length, done, failed, chunks, percent };
}

/** Coalesces rapid updates (embedding batches) to at most ~5 pushes per second. */
function emit(entry: Entry, immediate = false): void {
  recompute(entry.job);
  if (immediate) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    entry.emitter.emit("update", entry.job);
    return;
  }
  if (entry.timer) return;
  entry.timer = setTimeout(() => {
    entry.timer = null;
    entry.emitter.emit("update", entry.job);
  }, 200);
}

function log(entry: Entry, message: string, level: "info" | "error" = "info"): void {
  entry.job.log.push({ at: new Date().toISOString(), message, level });
  if (entry.job.log.length > 300) entry.job.log.splice(0, entry.job.log.length - 300);
}

export function getIndexJob(folderId: string): IndexJob | null {
  return jobs.get(folderId)?.job ?? null;
}

export function subscribeToIndexJob(folderId: string, onUpdate: (job: IndexJob) => void): () => void {
  const entry = jobs.get(folderId);
  if (!entry) return () => {};
  entry.emitter.on("update", onUpdate);
  return () => entry.emitter.off("update", onUpdate);
}

export async function startIndexing(
  folderId: string,
  opts: { reindexAll?: boolean; documentIds?: string[] } = {},
): Promise<IndexJob> {
  const existing = jobs.get(folderId);
  if (existing?.job.status === "running") throw new ConflictError("This folder is already being indexed. Wait for it to finish.");
  const folder = await getFolder(folderId);
  const docs = await claimDocumentsForIndexing(folderId, opts);
  if (!docs.length) {
    throw new ValidationError(
      opts.documentIds?.length
        ? "That document can't be indexed right now (it may already be indexing or was deleted)."
        : opts.reindexAll
          ? "This folder has no documents."
          : "Nothing to index — all documents are already indexed. Add documents first.",
    );
  }

  if (existing?.cleanup) clearTimeout(existing.cleanup);
  const entry: Entry = {
    job: {
      jobId: randomUUID(),
      folderId,
      folderName: folder.name,
      status: "running",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      files: docs.map((d) => ({
        documentId: d.id,
        fileName: d.fileName,
        sizeBytes: d.sizeBytes,
        stage: "queued",
        percent: 0,
        pages: null,
        chunks: null,
        embedded: 0,
        error: null,
        ms: null,
      })),
      log: [],
      totals: { files: docs.length, done: 0, failed: 0, chunks: 0, percent: 0 },
    },
    emitter: new EventEmitter(),
    timer: null,
    cleanup: null,
  };
  entry.emitter.setMaxListeners(50);
  jobs.set(folderId, entry);
  log(entry, `Started indexing ${docs.length} document${docs.length === 1 ? "" : "s"} in "${folder.name}".`);
  emit(entry, true);

  void (async () => {
    for (let i = 0; i < docs.length; i++) {
      await indexOne(entry, entry.job.files[i], docs[i]);
    }
    const { done, failed, chunks } = entry.job.totals;
    entry.job.status = failed && !done ? "failed" : "done";
    entry.job.finishedAt = new Date().toISOString();
    log(entry, `Finished: ${done} indexed, ${failed} failed, ${chunks} chunks stored.`, failed ? "error" : "info");
    emit(entry, true);
    entry.emitter.emit("finished", entry.job);
    entry.cleanup = setTimeout(() => {
      if (jobs.get(folderId) === entry) jobs.delete(folderId);
    }, KEEP_FINISHED_MS);
    entry.cleanup.unref();
  })();

  return entry.job;
}

async function indexOne(
  entry: Entry,
  file: FileProgress,
  doc: { id: string; fileName: string; fileKind: string; sizeBytes: number; content: Buffer },
): Promise<void> {
  const t0 = Date.now();
  const set = (patch: Partial<FileProgress>, immediate = false) => {
    Object.assign(file, patch);
    emit(entry, immediate);
  };
  try {
    // 1) Extract text (per page for PDFs, so citations can point to a page)
    set({ stage: "extracting", percent: 5 }, true);
    log(entry, `${doc.fileName}: extracting text…`);
    let pages: { page: number | null; text: string }[];
    let truncated = false;
    if (doc.fileKind === "pdf") {
      const texts = await pdfToPages(doc.content);
      let budget = MAX_DOSSIER_TEXT_CHARS;
      pages = [];
      for (let p = 0; p < texts.length; p++) {
        const t = texts[p].slice(0, Math.max(0, budget));
        if (t.length < texts[p].length) truncated = true;
        budget -= t.length;
        pages.push({ page: p + 1, text: t });
      }
      set({ pages: texts.length });
    } else {
      const extracted = await extractDocumentText(
        { originalname: doc.fileName, size: doc.sizeBytes, buffer: doc.content },
        { maxChars: MAX_DOSSIER_TEXT_CHARS },
      );
      truncated = extracted.truncated;
      pages = [{ page: null, text: extracted.text }];
    }

    // 2) Chunk
    set({ stage: "chunking", percent: 20 }, true);
    const chunks = pages.flatMap(({ page, text }) =>
      text.trim() ? chunkText(text, CHUNK_CHARS, CHUNK_OVERLAP).map((t) => ({ page, text: t })) : [],
    ).filter((c) => c.text.length >= 20);
    if (!chunks.length) throw new Error("No extractable text (scanned or image-only file? Run OCR first).");
    set({ chunks: chunks.length });
    log(entry, `${doc.fileName}: ${file.pages ? `${file.pages} page(s), ` : ""}${chunks.length} chunk(s)${truncated ? " (text truncated)" : ""}.`);

    // 3) Embed in batches
    set({ stage: "embedding", percent: 25 }, true);
    const embeddings: number[][] = [];
    for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
      embeddings.push(...(await embedBatch(chunks.slice(i, i + EMBED_BATCH).map((c) => c.text))));
      set({ embedded: embeddings.length, percent: 25 + Math.round((65 * embeddings.length) / chunks.length) });
    }

    // 4) Store
    set({ stage: "storing", percent: 92 }, true);
    await storeDocumentChunks(
      doc.id,
      entry.job.folderId,
      chunks.map((c, i) => ({ text: c.text, page: c.page, embedding: embeddings[i] })),
      { pageCount: file.pages, textTruncated: truncated },
    );
    set({ stage: "done", percent: 100, ms: Date.now() - t0 }, true);
    log(entry, `${doc.fileName}: indexed in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn("KB indexing failed", { documentId: doc.id, fileName: doc.fileName, error: message });
    await markDocumentFailed(doc.id, message).catch(() => {});
    set({ stage: "failed", error: message, ms: Date.now() - t0 }, true);
    log(entry, `${doc.fileName}: failed — ${message}`, "error");
  }
}
