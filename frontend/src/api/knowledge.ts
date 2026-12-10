/**
 * Client for the Knowledge Base (/api/kb/*): folders of user documents, indexing
 * with live progress, and the folder-scoped assistant (streamed answers with citations).
 */
import { ApiError } from "./client";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:4000";
const KB = `${API_BASE}/api/kb`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${KB}${path}`, { credentials: "include", ...init });
  } catch {
    throw new ApiError("Can't reach the server. Check that the backend is running.", 0);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export type KbDocStatus = "pending" | "indexing" | "indexed" | "failed";

export interface KbFolder {
  id: string;
  name: string;
  description: string | null;
  productId: string | null;
  productName: string | null;
  documentCount: number;
  indexedCount: number;
  pendingCount: number;
  failedCount: number;
  chunkCount: number;
  totalBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface KbDocument {
  id: string;
  folderId: string;
  fileName: string;
  fileKind: string;
  mimeType: string;
  sizeBytes: number;
  status: KbDocStatus;
  error: string | null;
  pageCount: number | null;
  chunkCount: number;
  textTruncated: boolean;
  createdAt: string;
  indexedAt: string | null;
}

export type FileStage = "queued" | "extracting" | "chunking" | "embedding" | "storing" | "done" | "failed";

export interface IndexJob {
  jobId: string;
  folderId: string;
  folderName: string;
  status: "running" | "done" | "failed";
  startedAt: string;
  finishedAt: string | null;
  files: {
    documentId: string;
    fileName: string;
    sizeBytes: number;
    stage: FileStage;
    percent: number;
    pages: number | null;
    chunks: number | null;
    embedded: number;
    error: string | null;
    ms: number | null;
  }[];
  log: { at: string; message: string; level: "info" | "error" }[];
  totals: { files: number; done: number; failed: number; chunks: number; percent: number };
}

export interface KbCitation {
  n: number;
  chunkId: string;
  documentId: string;
  fileName: string;
  page: number | null;
  excerpt: string;
  score: number;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export type ChatEvent =
  | { type: "status"; message: string }
  | { type: "sources"; citations: KbCitation[] }
  | { type: "delta"; text: string }
  | { type: "done"; content: string; citations: KbCitation[]; folderId: string }
  | { type: "error"; error: string };

/** Parses a text/event-stream body; calls onEvent for each `event:` / `data:` block. */
async function readSse(res: Response, onEvent: (event: string, data: unknown) => void): Promise<void> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (data.length) {
        try {
          onEvent(event, JSON.parse(data.join("\n")));
        } catch {
          /* ignore malformed block */
        }
      }
    }
  }
}

export const kb = {
  listFolders: () => request<KbFolder[]>("/folders"),
  createFolder: (input: { name: string; description?: string | null; productId?: string | null }) =>
    request<KbFolder>("/folders", json("POST", input)),
  getFolder: (id: string) => request<{ folder: KbFolder; documents: KbDocument[]; job: IndexJob | null }>(`/folders/${id}`),
  updateFolder: (id: string, patch: { name?: string; description?: string | null; productId?: string | null }) =>
    request<KbFolder>(`/folders/${id}`, json("PATCH", patch)),
  deleteFolder: (id: string) => request<void>(`/folders/${id}`, { method: "DELETE" }),

  uploadDocuments: (folderId: string, files: File[]) => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f, f.name));
    return request<{ added: KbDocument[]; skipped: { fileName: string; reason: string }[] }>(`/folders/${folderId}/documents`, {
      method: "POST",
      body: form,
    });
  },
  deleteDocument: (id: string) => request<void>(`/documents/${id}`, { method: "DELETE" }),
  /** Replaces a document's file with a new version; it then needs re-indexing. */
  reuploadDocument: (id: string, file: File) => {
    const form = new FormData();
    form.append("files", file, file.name);
    return request<{ document: KbDocument }>(`/documents/${id}/file`, { method: "PUT", body: form });
  },
  reindexDocument: (id: string) => request<IndexJob>(`/documents/${id}/index`, { method: "POST" }),
  fileUrl: (documentId: string, page?: number | null) => `${KB}/documents/${documentId}/file${page ? `#page=${page}` : ""}`,

  startIndexing: (folderId: string, reindexAll = false) => request<IndexJob>(`/folders/${folderId}/index`, json("POST", { reindexAll })),
  indexEventsUrl: (folderId: string) => `${KB}/folders/${folderId}/index/events`,

  /** Asks a question about one folder and streams the answer (nothing is saved). Abort the signal to stop. */
  ask: async (
    folderId: string,
    content: string,
    history: ChatTurn[],
    onEvent: (e: ChatEvent) => void,
    signal: AbortSignal,
  ): Promise<void> => {
    let res: Response;
    try {
      res = await fetch(`${KB}/chat`, {
        ...json("POST", { folderId, content, history }),
        credentials: "include",
        signal,
      });
    } catch {
      if (signal.aborted) return;
      throw new ApiError("Can't reach the server. Check that the backend is running.", 0);
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status);
    }
    try {
      await readSse(res, (_event, data) => onEvent(data as ChatEvent));
    } catch (err) {
      if (!signal.aborted) throw err;
    }
  },
};

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;
