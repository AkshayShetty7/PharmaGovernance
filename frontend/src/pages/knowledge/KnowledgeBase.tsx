import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  Search,
  CheckCircle2,
  Database,
  FilePlus2,
  Folder,
  FolderPlus,
  FolderUp,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import PageHeader from "../../components/PageHeader";
import LoadState from "../../components/LoadState";
import DropOverlay from "../../components/DropOverlay";
import { Pill } from "../../components/Pill";
import { alertDialog, confirmDialog } from "../../components/ConfirmDialog";
import { formatBytes, kb, type IndexJob, type KbDocument, type KbFolder } from "../../api/knowledge";
import "./knowledge.css";

const ACCEPTED = [".pdf", ".docx", ".doc", ".rtf", ".odt", ".pptx", ".xlsx", ".csv", ".txt", ".md"];
const SKIP_NAMES = /^(\.ds_store|thumbs\.db|desktop\.ini|~\$)/i;
const DIR_ATTRS = { webkitdirectory: "", directory: "" } as Record<string, string>;
const BATCH = 20;
const MAX_BYTES = 25 * 1024 * 1024;

const extOf = (n: string) => (n.lastIndexOf(".") === -1 ? "" : n.slice(n.lastIndexOf(".")).toLowerCase());

const STATUS_PILL: Record<KbDocument["status"], { color: "green" | "amber" | "blue" | "red"; label: string }> = {
  indexed: { color: "green", label: "Indexed" },
  pending: { color: "amber", label: "Not indexed" },
  indexing: { color: "blue", label: "Indexing" },
  failed: { color: "red", label: "Failed" },
};

const STAGE_LABEL: Record<IndexJob["files"][number]["stage"], string> = {
  queued: "Queued",
  extracting: "Extracting text",
  chunking: "Chunking",
  embedding: "Creating embeddings",
  storing: "Saving to database",
  done: "Indexed",
  failed: "Failed",
};

/** Reads dropped files and folders (recursively). */
async function readDrop(dt: DataTransfer): Promise<File[]> {
  const entries = Array.from(dt.items ?? [])
    .map((i) => (i as DataTransferItem & { webkitGetAsEntry?: () => any }).webkitGetAsEntry?.())
    .filter(Boolean);
  if (!entries.length) return Array.from(dt.files);
  const out: File[] = [];
  const walk = async (entry: any): Promise<void> => {
    if (entry.isFile) out.push(await new Promise<File>((res, rej) => entry.file(res, rej)));
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch: any[] = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  for (const e of entries) await walk(e);
  return out;
}

export default function KnowledgeBase() {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("folder");
  const [folders, setFolders] = useState<KbFolder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<null | { mode: "create" } | { mode: "edit"; folder: KbFolder }>(null);
  /** Upload result from the "New folder" dialog, shown in the new folder's view. */
  const [notice, setNotice] = useState<{ folderId: string; message: Notice } | null>(null);

  const loadFolders = useCallback(async () => {
    try {
      setFolders(await kb.listFolders());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load folders.");
    }
  }, []);
  useEffect(() => {
    loadFolders();
  }, [loadFolders]);

  const open = (id: string) => setParams({ folder: id });
  const shown = (folders ?? []).filter((f) => !query || `${f.name} ${f.productName ?? ""}`.toLowerCase().includes(query.toLowerCase()));
  const selected = folders?.find((f) => f.id === selectedId) ?? null;

  return (
    <div className="kb-page">
      <PageHeader
        breadcrumb={selectedId ? "Knowledge Base" : undefined}
        title={selectedId ? selected?.name ?? "Folder" : "Knowledge Base"}
        subtitle={
          selectedId
            ? undefined
            : "Create a folder per device (or SOP set), add its documents, then index them so the Assistant can answer questions with citations."
        }
        action={
          selectedId ? (
            <button className="btn btn-secondary" onClick={() => setParams({})}>
              <ArrowLeft /> All folders
            </button>
          ) : (
            <div className="kb-header-actions">
              {!!folders?.length && (
                <label className="kb-search-box">
                  <Search size={15} />
                  <input
                    type="search"
                    placeholder="Search folders…"
                    aria-label="Search folders"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              )}
              <button className="btn btn-primary" onClick={() => setDialog({ mode: "create" })}>
                <FolderPlus /> New folder
              </button>
            </div>
          )
        }
      />
      {error ? (
        <LoadState error={error} onRetry={loadFolders} />
      ) : !folders ? (
        <LoadState loading />
      ) : selectedId ? (
        <FolderDetail
          key={selectedId}
          folderId={selectedId}
          notice={notice?.folderId === selectedId ? notice.message : null}
          onChanged={loadFolders}
        />
      ) : !folders.length ? (
        <div className="kb-empty-center">
          <div className="card kb-folders kb-folders-empty">
            <div className="kb-folders-head">
              <span className="kb-folders-title">Folders (0)</span>
            </div>
            <div className="muted-note" style={{ padding: 8 }}>No folders yet.</div>
          </div>
        </div>
      ) : (
        <>
          <div className="kb-list-head">
            <span className="kb-folders-title">Folders ({folders.length})</span>
          </div>
          <div className="kb-folder-grid">
            {shown.map((f) => (
              <button key={f.id} className="kb-folder-card" onClick={() => open(f.id)} title={`Open ${f.name}`}>
                <span className="kb-folder-icon">
                  <Folder size={22} />
                </span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <div className="kb-folder-name">{f.name}</div>
                  <div className="kb-folder-meta">
                    <span
                      className={"kb-dot " + (f.failedCount ? "failed" : f.pendingCount ? "pending" : f.documentCount ? "ok" : "empty")}
                    />
                    {f.documentCount} doc{f.documentCount === 1 ? "" : "s"}
                    {f.pendingCount ? ` · ${f.pendingCount} not indexed` : f.documentCount ? " · indexed" : ""}
                  </div>
                  <div className="kb-folder-meta">
                    Created {new Date(f.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                  </div>
                </span>
                <ChevronRight size={18} className="kb-folder-chevron" />
              </button>
            ))}
          </div>
          {!shown.length && <div className="muted-note" style={{ padding: 8 }}>No folder matches “{query}”.</div>}
        </>
      )}
      {dialog && (
        <FolderDialog
          folder={dialog.mode === "edit" ? dialog.folder : null}
          onCancel={() => setDialog(null)}
          onSaved={(f, message) => {
            setDialog(null);
            setNotice(message ? { folderId: f.id, message } : null);
            loadFolders();
            if (f.id !== selectedId) open(f.id);
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------ folder detail

type Notice = { kind: "ok" | "error"; text: string; list?: string[] };

/** Filters the picked files, uploads them in batches of 20 and summarises the result. */
async function uploadFiles(folderId: string, picked: File[], onProgress: (done: number, total: number) => void): Promise<Notice> {
  const files = picked.filter((f) => !SKIP_NAMES.test(f.name));
  const bad = files.filter((f) => !ACCEPTED.includes(extOf(f.name)));
  const big = files.filter((f) => ACCEPTED.includes(extOf(f.name)) && f.size > MAX_BYTES);
  const ok = files.filter((f) => ACCEPTED.includes(extOf(f.name)) && f.size <= MAX_BYTES);
  if (!ok.length) {
    return { kind: "error", text: files.length ? `None of the files can be added. Accepted: ${ACCEPTED.join(", ")} (max 25 MB).` : "No files found." };
  }
  const skipped: string[] = [...bad.map((f) => `${f.name} — unsupported type`), ...big.map((f) => `${f.name} — larger than 25 MB`)];
  let added = 0;
  onProgress(0, ok.length);
  try {
    for (let i = 0; i < ok.length; i += BATCH) {
      const r = await kb.uploadDocuments(folderId, ok.slice(i, i + BATCH));
      added += r.added.length;
      skipped.push(...r.skipped.map((s) => `${s.fileName} — ${s.reason}`));
      onProgress(Math.min(i + BATCH, ok.length), ok.length);
    }
    return {
      kind: added ? "ok" : "error",
      text: added
        ? `Added ${added} document${added === 1 ? "" : "s"}. Click “Index” to make ${added === 1 ? "it" : "them"} searchable.`
        : "No new documents were added.",
      list: skipped.length ? skipped : undefined,
    };
  } catch (e) {
    return { kind: "error", text: `${added ? `Added ${added}, then stopped: ` : ""}${e instanceof Error ? e.message : "Upload failed."}`, list: skipped };
  }
}

function FolderDetail({
  folderId,
  notice,
  onChanged,
}: {
  folderId: string;
  notice: Notice | null;
  onChanged: () => void;
}) {
  const [data, setData] = useState<{ folder: KbFolder; documents: KbDocument[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<IndexJob | null>(null);
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<Notice | null>(notice);
  const [over, setOver] = useState(false);
  const [starting, setStarting] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const [busyDoc, setBusyDoc] = useState<string | null>(null);
  const reuploadInput = useRef<HTMLInputElement>(null);
  const reuploadTarget = useRef<KbDocument | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const esRef = useRef<EventSource | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await kb.getFolder(folderId);
      setData({ folder: d.folder, documents: d.documents });
      setJob(d.job?.status === "running" ? d.job : null);
      setError(null);
      return d;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the folder.");
      return null;
    }
  }, [folderId]);

  /** Live progress over Server-Sent Events (reconnects while the job is still running). */
  const follow = useCallback(() => {
    esRef.current?.close();
    const es = new EventSource(kb.indexEventsUrl(folderId), { withCredentials: true });
    esRef.current = es;
    let finished = false;
    const onJob = (e: MessageEvent) => {
      const j = JSON.parse(e.data) as IndexJob | null;
      setJob(j && j.status === "running" ? j : null);
      if (!j || j.status !== "running") {
        finished = true;
        es.close();
        load();
        onChanged();
      }
    };
    es.addEventListener("snapshot", onJob);
    es.addEventListener("update", onJob);
    es.onerror = () => {
      es.close();
      if (finished || esRef.current !== es) return;
      // Dropped connection: check the stored state and resume following if still running.
      load().then((d) => {
        if (d?.job?.status === "running" && esRef.current === es) setTimeout(() => esRef.current === es && setReconnect((n) => n + 1), 1500);
        else onChanged();
      });
    };
  }, [folderId, load, onChanged]);

  useEffect(() => {
    if (reconnect) follow();
  }, [reconnect, follow]);

  useEffect(() => {
    void load().then((d) => d?.job?.status === "running" && follow());
    return () => {
      esRef.current?.close();
      esRef.current = null;
    };
  }, [load, follow]);

  const addFiles = async (picked: File[]) => {
    setMessage(null);
    try {
      setMessage(await uploadFiles(folderId, picked, (done, total) => setUpload({ done, total })));
    } finally {
      setUpload(null);
      load();
      onChanged();
    }
  };

  const startIndex = async () => {
    setStarting(true);
    setMessage(null);
    try {
      setJob(await kb.startIndexing(folderId));
      follow();
      load();
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Couldn't start indexing." });
    } finally {
      setStarting(false);
    }
  };

  /** Replaces one document with a new file; it shows a Re-index button until it is indexed again. */
  const reupload = async (d: KbDocument, file: File) => {
    if (!ACCEPTED.includes(extOf(file.name))) {
      setMessage({ kind: "error", text: `${file.name}: unsupported type. Accepted: ${ACCEPTED.join(", ")}` });
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage({ kind: "error", text: `${file.name} is larger than 25 MB.` });
      return;
    }
    setBusyDoc(d.id);
    setMessage(null);
    try {
      await kb.reuploadDocument(d.id, file);
      setMessage({
        kind: "ok",
        text: `${file.name === d.fileName ? `Uploaded a new version of ${d.fileName}` : `Replaced ${d.fileName} with ${file.name}`}. Click “Re-index” on that row to make the new version searchable.`,
      });
      load();
      onChanged();
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Re-upload failed." });
    } finally {
      setBusyDoc(null);
    }
  };

  const reindexDoc = async (d: KbDocument) => {
    setBusyDoc(d.id);
    setMessage(null);
    try {
      setJob(await kb.reindexDocument(d.id));
      follow();
      load();
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Couldn't re-index the document." });
    } finally {
      setBusyDoc(null);
    }
  };

  const removeDoc = async (d: KbDocument) => {
    const ok = await confirmDialog({
      title: `Delete ${d.fileName}?`,
      message: "The file and its index are removed from this folder. Past answers that cited it keep their citation text.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await kb.deleteDocument(d.id);
      load();
      onChanged();
    } catch (e) {
      await alertDialog({ title: "Could not delete", message: e instanceof Error ? e.message : undefined });
    }
  };

  if (error) return <LoadState error={error} onRetry={load} />;
  if (!data) return <LoadState loading />;
  const { folder, documents } = data;
  const running = job?.status === "running";
  const toIndex = documents.filter((d) => d.status === "pending" || d.status === "failed").length;

  return (
    <div className="card">
      <div className="kb-detail-head">
        <div style={{ minWidth: 0 }}>
          <div className="card-title">Add documents, then index them</div>
          {folder.productName && (
            <div style={{ marginTop: 6 }}>
              <Pill color="blue">Device: {folder.productName}</Pill>
            </div>
          )}
          {folder.description && <div className="kb-detail-desc">{folder.description}</div>}
        </div>
      </div>

      <div className="kb-stats">
        <Stat value={folder.documentCount} label="Documents" />
        <Stat value={folder.indexedCount} label="Indexed" />
        <Stat value={folder.pendingCount} label="Not indexed" />
        <Stat value={folder.chunkCount.toLocaleString()} label="Chunks" />
        <Stat value={formatBytes(folder.totalBytes)} label="Total size" />
      </div>

      <DropOverlay
        disabled={!!upload}
        onDrop={async (dt) => addFiles(await readDrop(dt))}
        title={`Drop files to add to ${folder.name}`}
        hint="They're uploaded to this folder — click Index afterwards to make them searchable."
      />
      <div
        className={"kb-drop" + (over ? " over" : "")}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setOver(false);
          if (!upload) addFiles(await readDrop(e.dataTransfer));
        }}
      >
        {upload ? (
          <span className="chat-status">
            <Loader2 size={16} className="kb-spin" /> Uploading {upload.done} / {upload.total} file(s)…
          </span>
        ) : (
          <>
            <strong>Drop files or a whole folder here</strong>
            <div>PDF, Word, PowerPoint, Excel, CSV, TXT, Markdown · up to 25 MB each</div>
            <div className="kb-drop-buttons">
              <button className="btn btn-secondary" onClick={() => fileInput.current?.click()}>
                <FilePlus2 /> Add files
              </button>
              <button className="btn btn-secondary" onClick={() => folderInput.current?.click()}>
                <FolderUp /> Add a folder
              </button>
            </div>
          </>
        )}
        <input ref={fileInput} type="file" multiple hidden accept={ACCEPTED.join(",")} onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        <input ref={folderInput} type="file" multiple hidden {...DIR_ATTRS} onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>

      {message && (
        <div className={"kb-msg " + message.kind}>
          {message.text}
          {message.list?.length ? (
            <ul>
              {message.list.slice(0, 12).map((s) => <li key={s}>{s}</li>)}
              {message.list.length > 12 && <li>…and {message.list.length - 12} more</li>}
            </ul>
          ) : null}
        </div>
      )}

      {!running && !!toIndex && (
        <div className="kb-index-bar">
          <span>
            <strong>{toIndex}</strong> document{toIndex === 1 ? " is" : "s are"} not indexed yet. Indexing extracts the text, splits it into chunks,
            creates embeddings and stores them so the Assistant can search them.
          </span>
          <button className="btn btn-primary" onClick={() => startIndex()} disabled={starting || !!upload}>
            {starting ? <Loader2 className="kb-spin" /> : <Database />} Index {toIndex} document{toIndex === 1 ? "" : "s"}
          </button>
        </div>
      )}

      {running && job && <IndexProgress job={job} showLog={showLog} onToggleLog={() => setShowLog((s) => !s)} />}

      <div style={{ marginTop: 20 }}>
        <div className="card-title" style={{ marginBottom: 8 }}>Documents</div>
        <input
          ref={reuploadInput}
          type="file"
          hidden
          accept={ACCEPTED.join(",")}
          onChange={(e) => {
            const file = e.target.files?.[0];
            const target = reuploadTarget.current;
            e.target.value = "";
            if (file && target) reupload(target, file);
          }}
        />
        {!documents.length ? (
          <div className="muted-note">No documents yet.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="kb-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Size</th>
                  <th>Pages</th>
                  <th>Chunks</th>
                  <th>Status</th>
                  <th>Added</th>
                  <th style={{ textAlign: "center" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((d) => (
                  <tr key={d.id}>
                    <td style={{ maxWidth: 380 }}>
                      <a href={kb.fileUrl(d.id)} target="_blank" rel="noreferrer" title="Open the original file">
                        {d.fileName}
                      </a>
                      {d.error && <div className="kb-file-sub" style={{ color: "var(--red-600)" }}>{d.error}</div>}
                      {d.textTruncated && <div className="kb-file-sub">Very long document — only the first part was indexed.</div>}
                    </td>
                    <td>{formatBytes(d.sizeBytes)}</td>
                    <td>{d.pageCount ?? "—"}</td>
                    <td>{d.status === "indexed" ? d.chunkCount : "—"}</td>
                    <td>
                      <Pill color={STATUS_PILL[d.status].color}>{STATUS_PILL[d.status].label}</Pill>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{new Date(d.createdAt).toLocaleDateString()}</td>
                    <td>
                      <div className="kb-row-actions">
                        <button
                          className="kb-action-btn"
                          title="Upload a new version of this file and re-index it"
                          onClick={() => {
                            reuploadTarget.current = d;
                            reuploadInput.current?.click();
                          }}
                          disabled={running || busyDoc === d.id || d.status === "indexing"}
                        >
                          {busyDoc === d.id ? <Loader2 size={14} className="kb-spin" /> : <Upload size={14} />} Re-upload
                        </button>
                        {(d.status === "pending" || d.status === "failed") && (
                          <button
                            className="kb-action-btn primary"
                            title="Extract, chunk and embed this document"
                            onClick={() => reindexDoc(d)}
                            disabled={running || busyDoc === d.id}
                          >
                            {/* indexedAt is set only if an earlier version was indexed, i.e. the file was re-uploaded. */}
                            {d.indexedAt ? (
                              <>
                                <RefreshCw size={14} /> Re-index
                              </>
                            ) : (
                              <>
                                <Database size={14} /> Index
                              </>
                            )}
                          </button>
                        )}
                        <button className="kb-icon-btn" title="Delete" onClick={() => removeDoc(d)} disabled={running || d.status === "indexing"}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="kb-stat">
      <div className="kb-stat-value">{value}</div>
      <div className="kb-stat-label">{label}</div>
    </div>
  );
}

function IndexProgress({ job, showLog, onToggleLog }: { job: IndexJob; showLog: boolean; onToggleLog: () => void }) {
  const running = job.status === "running";
  const logRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [job.log.length, showLog]);
  const { files, done, failed, chunks, percent } = job.totals;
  return (
    <div className="kb-progress" aria-live="polite">
      <div className="kb-progress-head">
        {running ? (
          <Loader2 size={18} className="kb-spin" style={{ color: "var(--brand)" }} />
        ) : failed ? (
          <AlertTriangle size={18} style={{ color: "var(--amber-600)" }} />
        ) : (
          <CheckCircle2 size={18} style={{ color: "var(--green-600)" }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="title">{running ? `Indexing… ${percent}%` : failed ? "Indexing finished with errors" : "Indexing complete"}</div>
          <div className="sub">
            {done} of {files} indexed{failed ? ` · ${failed} failed` : ""} · {chunks.toLocaleString()} chunks stored
          </div>
          <div className={"kb-bar" + (!running ? (failed ? " fail" : " ok") : "")} style={{ marginTop: 8 }}>
            <span style={{ width: `${percent}%` }} />
          </div>
        </div>
        <button className="btn btn-ghost" onClick={onToggleLog}>{showLog ? "Hide log" : "Show log"}</button>
      </div>
      <div style={{ maxHeight: 320, overflowY: "auto" }}>
        {job.files.map((f) => (
          <div className="kb-file-row" key={f.documentId}>
            <div style={{ minWidth: 0 }}>
              <div className="kb-file-name" title={f.fileName}>{f.fileName}</div>
              <div className="kb-file-sub">
                {formatBytes(f.sizeBytes)}
                {f.pages != null && ` · ${f.pages} page${f.pages === 1 ? "" : "s"}`}
                {f.chunks != null && ` · ${f.chunks} chunk${f.chunks === 1 ? "" : "s"}`}
                {f.stage === "embedding" && f.chunks ? ` · ${f.embedded}/${f.chunks} embedded` : ""}
                {f.ms != null && ` · ${(f.ms / 1000).toFixed(1)} s`}
              </div>
              {f.error && <div className="kb-file-sub" style={{ color: "var(--red-600)" }}>{f.error}</div>}
            </div>
            <span className={"kb-stage " + (f.stage === "done" ? "done" : f.stage === "failed" ? "failed" : "")}>
              {f.stage === "done" ? <CheckCircle2 size={14} /> : f.stage === "failed" ? <XCircle size={14} /> : f.stage === "queued" ? null : <Loader2 size={14} className="kb-spin" />}
              {STAGE_LABEL[f.stage]}
            </span>
            <div className={"kb-bar" + (f.stage === "done" ? " ok" : f.stage === "failed" ? " fail" : "")}>
              <span style={{ width: `${f.stage === "failed" ? 100 : f.percent}%` }} />
            </div>
          </div>
        ))}
      </div>
      {showLog && (
        <pre className="kb-log" ref={logRef}>
          {job.log.map((l, i) => (
            <div key={i} className={l.level === "error" ? "err" : undefined}>
              {new Date(l.at).toLocaleTimeString()}  {l.message}
            </div>
          ))}
        </pre>
      )}
    </div>
  );
}

// ------------------------------------------------------------ create / edit dialog

function FolderDialog({
  folder,
  onCancel,
  onSaved,
}: {
  folder: KbFolder | null;
  onCancel: () => void;
  onSaved: (f: KbFolder, notice?: Notice) => void;
}) {
  const creating = !folder;
  const [name, setName] = useState(folder?.name ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => nameRef.current?.focus(), 0);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, busy]);

  /** Adds picked files (skipping system files and exact duplicates of what's already listed). */
  const pick = (picked: File[]) => {
    const usable = picked.filter((f) => !SKIP_NAMES.test(f.name));
    setFiles((cur) => {
      const key = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;
      const seen = new Set(cur.map(key));
      return [...cur, ...usable.filter((f) => !seen.has(key(f)))];
    });
  };
  const unsupported = files.filter((f) => !ACCEPTED.includes(extOf(f.name)) || f.size > MAX_BYTES).length;
  const totalBytes = files.reduce((n, f) => n + f.size, 0);

  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    const input = { name: name.trim() };
    let saved: KbFolder;
    try {
      setProgress(creating ? "Creating folder…" : "Saving…");
      saved = folder ? await kb.updateFolder(folder.id, input) : await kb.createFolder(input);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the folder.");
      setBusy(false);
      setProgress(null);
      return;
    }
    if (!creating || !files.length) {
      onSaved(saved);
      return;
    }
    // The folder exists now; whatever happens with the upload, open it.
    const notice = await uploadFiles(saved.id, files, (done, total) => setProgress(`Uploading ${done} / ${total} file(s)…`));
    onSaved(saved, notice);
  };

  return createPortal(
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="dialog-box kb-form kb-dialog" role="dialog" aria-modal="true" aria-labelledby="kb-folder-title">
        <div className="dialog-head">
          <span className="dialog-icon"><FolderPlus size={18} /></span>
          <div className="dialog-title" id="kb-folder-title">{folder ? "Edit folder" : "New folder"}</div>
        </div>
        <form
          style={{ marginTop: 16 }}
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="field">
            <label className="field-label" htmlFor="kb-name">
              <span>Folder name <span className="req">*</span></span>
            </label>
            <input id="kb-name" ref={nameRef} type="text" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. NovaPulse ECG Monitor — SOPs" disabled={busy} />
          </div>

          {creating && (
            <div className="field">
              <div className="field-label">
                <span>Documents (optional)</span>
                {!!files.length && <span className="muted-note">{files.length} file{files.length === 1 ? "" : "s"} · {formatBytes(totalBytes)}</span>}
              </div>
              <div
                className={"kb-drop kb-drop-compact" + (over ? " over" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={async (e) => {
                  e.preventDefault();
                  setOver(false);
                  if (!busy) pick(await readDrop(e.dataTransfer));
                }}
              >
                <div>Drop files or a folder here, or</div>
                <div className="kb-drop-buttons">
                  <button type="button" className="btn btn-secondary" onClick={() => fileInput.current?.click()} disabled={busy}>
                    <FilePlus2 /> Add files
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => folderInput.current?.click()} disabled={busy}>
                    <FolderUp /> Add a folder
                  </button>
                </div>
                <input ref={fileInput} type="file" multiple hidden accept={ACCEPTED.join(",")} onChange={(e) => { pick(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
                <input ref={folderInput} type="file" multiple hidden {...DIR_ATTRS} onChange={(e) => { pick(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
              </div>
              {!!files.length && (
                <ul className="kb-pick-list">
                  {files.map((f, i) => {
                    const bad = !ACCEPTED.includes(extOf(f.name)) ? "unsupported type" : f.size > MAX_BYTES ? "over 25 MB" : null;
                    return (
                      <li key={`${f.name}-${i}`} className={bad ? "bad" : undefined}>
                        <span className="kb-pick-name" title={f.name}>{f.name}</span>
                        <span className="kb-pick-size">{bad ?? formatBytes(f.size)}</span>
                        <button type="button" className="kb-icon-btn" title="Remove" disabled={busy} onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}>
                          <XCircle size={14} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {!!unsupported && <div className="muted-note" style={{ marginTop: 6 }}>{unsupported} file(s) will be skipped (unsupported type or over 25 MB).</div>}
            </div>
          )}

          {error && <div className="kb-msg error">{error}</div>}
          <div className="dialog-actions" style={{ alignItems: "center" }}>
            {progress && (
              <span className="chat-status" style={{ marginRight: "auto" }}>
                <Loader2 size={15} className="kb-spin" /> {progress}
              </span>
            )}
            <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!name.trim() || busy}>
              {folder ? "Save" : files.length ? `Create & upload ${files.length - unsupported || ""}`.trim() : "Create folder"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
