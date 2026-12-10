import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowUp, Ban, CheckCircle2, Database, FileText, Folder, FolderPlus, Loader2, MessageSquareReply, Paperclip, Sparkles, Upload, XCircle, Package, Landmark } from "lucide-react";
import { api, type ApiProduct } from "../../api/client";
import { useApi } from "../../api/useApi";
import OfflineNotice from "../../components/OfflineNotice";
import { regulatorQueryApi, type QueryMarket } from "../../api/regulatorQueries";
import "../knowledge/knowledge.css";
import "./regulatorQueries.css";
import Select from "../../components/Select";
import { useToast } from "../../components/Toast";
import DropOverlay from "../../components/DropOverlay";
import DeviceCombobox from "../../components/DeviceCombobox";
import { readDroppedFiles } from "../../utils/dropFiles";

// Keep in sync with backend/src/utils/documentText.ts and middleware/uploadDocuments.ts (uploadDossierDocuments)
const ACCEPTED = [".pdf", ".doc", ".docx", ".rtf", ".odt", ".pptx", ".xlsx", ".csv", ".txt", ".md"];
const MAX_FILE_MB = 25;
const MAX_FILES = 100;
const BATCH = 5; // backend accepts at most 5 files per dossier upload
// Marks documents indexed from this page; only devices with these appear in the device list.
// Keep in sync with REGULATORY_RESPONSE_DOC_TYPE in backend/src/repository/productRepository.ts
const DOC_TYPE = "Regulatory response source";
const SKIP_NAMES = /^(_readme|readme|\.ds_store|thumbs\.db|desktop\.ini)/i;
const DIR_ATTRS = { webkitdirectory: "", directory: "" } as Record<string, string>;

const extOf = (n: string) => (n.lastIndexOf(".") === -1 ? "" : n.slice(n.lastIndexOf(".")).toLowerCase());
const label = (p: ApiProduct) => `${p.name}${p.model ? ` (${p.model})` : ""}`;

type PickKind = "files" | "folder";
type FileState = "queued" | "indexing" | "indexed" | "failed" | "cancelled";
interface IndexRow {
  name: string;
  state: FileState;
  error?: string;
}
interface IndexRun {
  deviceName: string;
  rows: IndexRow[];
  skipped: string[];
  finished: boolean;
  cancelled: boolean;
}
/** Where the next picked files go: a new device, or one that already has indexed documents. */
type Target = { mode: "new"; name: string; model: string; productId?: string } | { mode: "existing"; productId: string };

/**
 * Regulatory Responses — start a new record (same layout as the AI Assistant).
 * Header: indexed device and regulator. Composer: attach documents or a folder — choose a new
 * device or an already-indexed one — the files are indexed into that device's dossier (pop-up with
 * progress, cancellable), then paste the questions. Answers are drafted from the indexed documents
 * on the record's own screen (RegulatorQueryDetail).
 */
export default function RegulatorQueries() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const products = useApi(api.listProducts);

  const [productId, setProductId] = useState(params.get("product") ?? "");
  const [market, setMarket] = useState<QueryMarket>("US");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<IndexRun | null>(null);
  const [showRun, setShowRun] = useState(false);
  const [indexed, setIndexed] = useState<string[]>([]); // files indexed for the selected device in this session
  // The same files, kept so their questions can be read when the person presses Enter.
  const [indexedFiles, setIndexedFiles] = useState<{ file: File; path: string }[]>([]);
  const [chooser, setChooser] = useState<PickKind | null>(null); // "New upload or existing device?" pop-up
  const [dropped, setDropped] = useState<{ file: File; path: string }[] | null>(null); // files dragged onto the page
  const target = useRef<Target | null>(null);
  const runToken = useRef<{ cancelled: boolean } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const all = products.data ?? [];
  const indexedDevices = all.filter((p) => (p.indexedDocuments ?? 0) > 0 || p.id === productId);
  const device = all.find((p) => p.id === productId);
  const indexing = !!run && !run.finished;

  const selectDevice = (id: string) => {
    setProductId(id);
    setIndexed([]);
    setIndexedFiles([]);
    setRun(null);
  };

  /** Called from the chooser pop-up (a user click, so the browser allows opening the file picker). */
  const choose = (t: Target, kind: PickKind) => {
    target.current = t;
    setChooser(null);
    // Files were dropped on the page: index those instead of opening the picker.
    if (dropped) {
      const items = dropped;
      setDropped(null);
      startIndexing(items);
      return;
    }
    (kind === "folder" ? folderInput : fileInput).current?.click();
  };

  const resolveDevice = async (t: Target): Promise<ApiProduct> => {
    if (t.mode === "existing" || t.productId) {
      const p = all.find((x) => x.id === t.productId);
      if (!p) throw new Error("That device is no longer available.");
      return p;
    }
    // Reuse a device with exactly this name (and model) instead of creating a duplicate.
    const same = all.find(
      (p) => p.name.trim().toLowerCase() === t.name.trim().toLowerCase() && (!t.model.trim() || p.model.trim().toLowerCase() === t.model.trim().toLowerCase()),
    );
    if (same) return same;
    return api.createProduct({ name: t.name.trim(), model: t.model.trim() });
  };

  const startIndexing = async (picked: { file: File; path: string }[]) => {
    setError(null);
    const t = target.current;
    if (!t) return;

    const skipped: string[] = [];
    const files: { file: File; path: string }[] = [];
    for (const p of picked) {
      if (SKIP_NAMES.test(p.file.name)) continue;
      if (!ACCEPTED.includes(extOf(p.file.name))) skipped.push(`${p.path}: unsupported type`);
      else if (p.file.size > MAX_FILE_MB * 1048576) skipped.push(`${p.path}: larger than ${MAX_FILE_MB} MB`);
      else if (files.length >= MAX_FILES) skipped.push(`${p.path}: at most ${MAX_FILES} files at a time`);
      else files.push(p);
    }
    if (!files.length) {
      setRun({ deviceName: "", rows: [], skipped, finished: true, cancelled: false });
      setShowRun(true);
      return;
    }

    let dev: ApiProduct;
    try {
      dev = await resolveDevice(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the device.");
      return;
    }
    if (dev.id !== productId) {
      setProductId(dev.id);
      setIndexed([]);
    setIndexedFiles([]);
    }

    // Each run has its own token, so a cancelled run that's still finishing can't touch a newer one.
    const token = { cancelled: false };
    runToken.current = token;
    setRun({ deviceName: dev.name, rows: files.map((f) => ({ name: f.path, state: "queued" })), skipped, finished: false, cancelled: false });
    setShowRun(true);

    const update = (from: number, to: number, patch: Partial<IndexRow>) => {
      if (runToken.current !== token) return;
      setRun((r) => r && { ...r, rows: r.rows.map((row, i) => (i >= from && i < to ? { ...row, ...patch } : row)) });
    };

    let okCount = 0;
    let failedCount = 0;
    for (let i = 0; i < files.length; i += BATCH) {
      if (token.cancelled) break;
      const batch = files.slice(i, i + BATCH);
      update(i, i + batch.length, { state: "indexing" });
      try {
        await api.uploadProductDocuments(dev.id, DOC_TYPE, batch.map((b) => b.file));
        update(i, i + batch.length, { state: "indexed" });
        okCount += batch.length;
        if (runToken.current === token) {
          setIndexed((names) => [...names, ...batch.map((b) => b.path)]);
          setIndexedFiles((all) => [...all, ...batch]);
        }
      } catch (e) {
        update(i, i + batch.length, { state: "failed", error: e instanceof Error ? e.message : "Indexing failed." });
        failedCount += batch.length;
      }
    }
    if (runToken.current === token) {
      setRun((r) => r && { ...r, finished: true });
      if (failedCount && !okCount) toast.error("Indexing failed", `None of the ${failedCount} file(s) could be indexed for ${dev.name}.`);
      else if (failedCount) toast.info(`${okCount} question file(s) indexed`, `${failedCount} failed — see the details in the pop-up.`);
      else toast.success(`${okCount} question file${okCount === 1 ? "" : "s"} indexed`, `${dev.name} is ready — paste the regulator's questions.`);
    }
    products.reload(); // refresh which devices have indexed documents
  };

  /** Stops after the files already sent to the server; the rest are not indexed. */
  const cancelIndexing = () => {
    if (runToken.current) runToken.current.cancelled = true;
    setRun((r) => r && { ...r, finished: true, cancelled: true, rows: r.rows.map((row) => (row.state === "queued" ? { ...row, state: "cancelled" } : row)) });
    setShowRun(false);
    toast.info("Indexing cancelled", "Files already being read will still finish.");
  };

  const onPick = (list: FileList | null) => {
    if (!list || !list.length) return;
    startIndexing(
      Array.from(list).map((f) => ({ file: f, path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name })),
    );
  };

  const hasQuestions = text.trim().length > 0 || indexedFiles.length > 0;
  const canSubmit = !busy && !indexing && Boolean(productId) && hasQuestions;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      // The questions come from the indexed question files plus anything typed in the box.
      // Plain-text files are read here; the first PDF / Word file goes to the server to be read there.
      const parts: string[] = [];
      let letterFile: File | null = null;
      const extra: string[] = [];
      for (const { file, path } of indexedFiles) {
        if (/\.(txt|md|csv)$/i.test(file.name)) parts.push(`--- ${path} ---\n${(await file.text()).trim()}`);
        else if (!letterFile) letterFile = file;
        else extra.push(path);
      }
      if (text.trim()) parts.push(text.trim());
      const created = await regulatorQueryApi.createFromLetter({
        productId,
        market,
        text: parts.join("\n\n").slice(0, 100_000),
        file: letterFile,
        // Reference and dates come from the letter / defaults (received today; FDA due in 180 days).
        regulatorReference: "",
        receivedOn: "",
        dueOn: "",
      });
      if (extra.length) toast.info("Some files weren't read for questions", `Only one PDF / Word file is read per response — skipped: ${extra.join(", ")}`);
      // The record page drafts every answer as soon as it opens.
      navigate(`/regulator-queries/${created.id}?autogen=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  const hint = indexing
    ? "Indexing the question files… you can continue once it's done."
    : !productId
      ? "Select a device's questions, or attach question files for a new device."
      : !hasQuestions
        ? "Attach the regulator's question files, or paste the questions."
        : busy
          ? "Reading the questions… this can take up to a minute."
          : indexedFiles.length && !text.trim()
            ? "Click Generate answers — the questions are read from the uploaded files and every answer is drafted."
            : "Press Enter (or Generate answers) to read the questions and draft every answer.";

  return (
    <div className="chat-shell chat-shell-single">
      <section className="chat-main">
        <div className="chat-top rq-top">
          <div className="chat-top-title">Regulatory Responses</div>
          <Select
            className="chat-folder-select"
            menuClassName="slim-scroll"
            value={productId}
            disabled={busy || indexing || products.loading}
            onChange={(e) => selectDevice(e.target.value)}
            aria-label="Device questions"
            icon={Package}
          >
            {products.loading && <option value="">Loading devices…</option>}
            {!products.loading && <option value="">{indexedDevices.length ? "Select device questions…" : "No questions uploaded yet"}</option>}
            {indexedDevices.map((p) => (
              <option key={p.id} value={p.id}>
                {label(p)}
              </option>
            ))}
          </Select>
          <Select
            className="chat-folder-select"
            value={market}
            disabled={busy}
            onChange={(e) => setMarket(e.target.value as QueryMarket)}
            aria-label="Regulator"
            icon={Landmark}
          >
            <option value="US">US — FDA</option>
            <option value="EU">EU — MDR notified body</option>
          </Select>
        </div>

        <div className="chat-scroll rq-center">
          {products.error ? (
            <OfflineNotice error={products.error} what="the device list" onRetry={products.reload} />
          ) : (
          <div className="chat-welcome">
            <span className="icon">
              <MessageSquareReply size={24} />
            </span>
            <h2>Answer regulator questions</h2>
            <p>
              {device ? (
                <>
                  Questions for <strong>{device.name}</strong>
                  {device.indexedDocuments ? ` (${device.indexedDocuments} file${device.indexedDocuments === 1 ? "" : "s"} uploaded)` : ""}. Attach more question files or paste the questions below.
                </>
              ) : (
                "Select a device's questions, or attach the regulator's question files / a folder for a new device — or paste the questions."
              )}
            </p>

            {products.data && products.data.length === 0 && (
              <p style={{ marginTop: 12 }}>
                No devices yet. <Link to="/products">Add one on the Devices page.</Link>
              </p>
            )}
          </div>
          )}
        </div>

        <div className="chat-composer-wrap">
          {error && (
            <div className="alert-box chat-error">
              <AlertTriangle /> <span>{error}</span>
            </div>
          )}
          {indexed.length > 0 && (
            <div className="rq-composer-file" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 12.5, color: "var(--green-600)", display: "inline-flex", alignItems: "center", gap: 5 }}>
                <Database size={14} /> {indexed.length} question file{indexed.length === 1 ? "" : "s"} indexed
              </span>
              {indexed.slice(0, 4).map((n) => (
                <span key={n} className="rq-file-chip" title={n}>
                  <FileText size={14} color="var(--red-600)" />
                  <span>{n}</span>
                </span>
              ))}
              {indexed.length > 4 && (
                <button type="button" className="link-btn" onClick={() => setShowRun(true)}>
                  +{indexed.length - 4} more
                </button>
              )}
              <button type="button" className="btn btn-primary rq-generate-btn" disabled={!canSubmit} onClick={submit}>
                {busy ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
                {busy ? "Reading the questions…" : "Generate answers"}
              </button>
            </div>
          )}
          <div className="chat-composer" style={{ flexDirection: "column", alignItems: "stretch", gap: 4, padding: "10px 12px 10px 14px" }}>
            <textarea
              style={{ width: "100%" }}
              rows={1}
              value={text}
              maxLength={100000}
              disabled={busy || indexing}
              placeholder={indexing ? "Indexing the question files — please wait…" : "Paste the regulator's questions here…"}
              onChange={(e) => {
                setText(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                title={`Attach question files (${ACCEPTED.join(", ")} · ${MAX_FILE_MB} MB each)`}
                aria-label="Attach question files"
                disabled={busy || indexing || products.loading}
                onClick={() => setChooser("files")}
                className="icon-btn"
              >
                <Paperclip size={16} />
              </button>
              <button
                type="button"
                title="Attach a folder of question files"
                aria-label="Attach a folder"
                disabled={busy || indexing || products.loading}
                onClick={() => setChooser("folder")}
                className="icon-btn"
              >
                <Folder size={16} />
              </button>
              <input ref={fileInput} type="file" multiple hidden accept={ACCEPTED.join(",")} onChange={(e) => { onPick(e.target.files); e.target.value = ""; }} />
              <input ref={folderInput} type="file" multiple hidden {...DIR_ATTRS} onChange={(e) => { onPick(e.target.files); e.target.value = ""; }} />
              <span style={{ flex: 1 }} />
              <button className="chat-send" onClick={submit} disabled={!canSubmit} title="Extract questions (Enter)" aria-label="Extract questions">
                {busy ? <Loader2 size={18} className="spin" /> : <ArrowUp size={18} />}
              </button>
            </div>
          </div>
          <div className="chat-disclaimer">{hint}</div>
        </div>
      </section>

      <DropOverlay
        disabled={busy || indexing || products.loading || !!chooser}
        onDrop={async (dt) => {
          const items = await readDroppedFiles(dt);
          if (!items.length) return;
          setDropped(items);
          setChooser("files");
        }}
        title="Drop question files or a folder"
        hint="Next, choose a new device or one that already has questions — then they're indexed."
      />
      {chooser && (
        <UploadTargetDialog
          kind={chooser}
          droppedCount={dropped?.length}
          devices={all.filter((p) => (p.indexedDocuments ?? 0) > 0)}
          allDevices={all}
          currentId={productId}
          onChoose={(t) => choose(t, chooser)}
          onCancel={() => {
            setChooser(null);
            setDropped(null);
          }}
        />
      )}
      {run && showRun && (
        <IndexingDialog
          run={run}
          onCancel={cancelIndexing}
          onClose={() => setShowRun(false)}
          onGenerate={
            canSubmit
              ? () => {
                  setShowRun(false);
                  submit();
                }
              : undefined
          }
        />
      )}

      <style>{"@keyframes spin{to{transform:rotate(360deg)}} .spin{animation:spin 1s linear infinite}"}</style>
    </div>
  );
}

/** "New upload" (new device) or "add to a device that's already indexed", then open the file / folder picker. */
function UploadTargetDialog({
  kind,
  droppedCount,
  devices,
  allDevices,
  currentId,
  onChoose,
  onCancel,
}: {
  kind: PickKind;
  /** Files already dropped on the page — index these instead of opening the picker. */
  droppedCount?: number;
  devices: ApiProduct[];
  /** Every device from the Devices section, for the searchable name field. */
  allDevices: ApiProduct[];
  currentId: string;
  onChoose: (t: Target) => void;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<"new" | "existing">(devices.length ? "existing" : "new");
  const [existingId, setExistingId] = useState(devices.some((d) => d.id === currentId) ? currentId : devices[0]?.id ?? "");
  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null); // device chosen from the Devices list
  const what = kind === "folder" ? "folder" : "files";
  const ok = mode === "new" ? name.trim().length > 0 : Boolean(existingId);

  const option = (value: "new" | "existing", icon: ReactNode, title: string, sub: string, disabled = false) => (
    <label
      style={{
        display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 14px", borderRadius: 12, cursor: disabled ? "not-allowed" : "pointer",
        border: `1.5px solid ${mode === value ? "var(--brand)" : "var(--border)"}`, background: mode === value ? "var(--brand-light)" : "var(--white)",
        opacity: disabled ? 0.55 : 1, flex: 1,
      }}
    >
      <input type="radio" name="rq-target" checked={mode === value} disabled={disabled} onChange={() => setMode(value)} style={{ marginTop: 3 }} />
      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, color: "var(--ink-900)", fontSize: 14 }}>
          {icon} {title}
        </span>
        <span style={{ fontSize: 12.5, color: "var(--ink-500)" }}>{sub}</span>
      </span>
    </label>
  );

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog-box" role="dialog" aria-modal="true" aria-labelledby="rq-target-title" style={{ width: 560, maxWidth: "calc(100vw - 32px)" }}>
        <div className="dialog-head">
          <span className="dialog-icon">
            <Upload size={18} />
          </span>
          <div className="dialog-title" id="rq-target-title">
            {droppedCount ? `Index ${droppedCount} dropped file${droppedCount === 1 ? "" : "s"}` : `Upload question ${what}`}
          </div>
        </div>
        <div className="dialog-message" style={{ marginBottom: 12 }}>
          Upload the regulator's questions for a new device, or add them to a device that already has questions.
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {option("new", <FolderPlus size={15} />, "New upload", "Questions about a device that has none uploaded yet.")}
          {option(
            "existing",
            <Database size={15} />,
            "Existing device questions",
            devices.length ? `Add to the questions of one of ${devices.length} device(s).` : "No questions uploaded yet.",
            !devices.length,
          )}
        </div>

        <div style={{ marginTop: 14 }}>
          {mode === "new" ? (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", gap: 10 }}>
              <div className="field" style={{ margin: 0 }}>
                <div className="field-label">Device the questions are about</div>
                <DeviceCombobox
                  devices={allDevices}
                  value={name}
                  selectedId={pickedId}
                  autoFocus
                  placeholder="Search devices or type a new name…"
                  tagFor={(d) => ((d.indexedDocuments ?? 0) > 0 ? "Has questions" : null)}
                  onText={(t) => {
                    setName(t);
                    setPickedId(null);
                  }}
                  onPick={(d) => {
                    setName(d.name);
                    setModel(d.model ?? "");
                    setPickedId(d.id);
                  }}
                />
                <div className="combo-hint">
                  {pickedId
                    ? "From Devices — the questions are added to this device."
                    : name.trim()
                      ? `“${name.trim()}” isn't in Devices — a new device will be created.`
                      : "Pick a device from the Devices list, or type a new name."}
                </div>
              </div>
              <div className="field" style={{ margin: 0 }}>
                <div className="field-label">Model (optional)</div>
                <input
                  type="text"
                  value={model}
                  maxLength={200}
                  placeholder="e.g. NP-100"
                  disabled={!!pickedId}
                  onChange={(e) => setModel(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="field" style={{ margin: 0 }}>
              <div className="field-label">Device</div>
              <Select value={existingId} menuClassName="slim-scroll" onChange={(e) => setExistingId(e.target.value)} aria-label="Device questions">
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {label(d)} · {d.indexedDocuments} file{d.indexedDocuments === 1 ? "" : "s"}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>

        <div className="dialog-actions" style={{ marginTop: 18 }}>
          <button className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!ok}
            onClick={() => onChoose(mode === "new" ? { mode: "new", name, model, productId: pickedId ?? undefined } : { mode: "existing", productId: existingId })}
          >
            {droppedCount ? (
              <>
                <Upload size={15} /> Index {droppedCount} file{droppedCount === 1 ? "" : "s"}
              </>
            ) : (
              <>
                {kind === "folder" ? <Folder size={15} /> : <Paperclip size={15} />} Choose {what}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Pop-up with a progress bar while the attached documents are indexed into the device's dossier. */
function IndexingDialog({
  run,
  onCancel,
  onClose,
  onGenerate,
}: {
  run: IndexRun;
  onCancel: () => void;
  onClose: () => void;
  /** Read the questions from the indexed files and draft every answer. */
  onGenerate?: () => void;
}) {
  const total = run.rows.length;
  const done = run.rows.filter((r) => r.state === "indexed" || r.state === "failed").length;
  const failed = run.rows.filter((r) => r.state === "failed").length;
  const cancelled = run.rows.filter((r) => r.state === "cancelled").length;
  const ok = run.rows.filter((r) => r.state === "indexed").length;
  const pct = total ? Math.round((done / total) * 100) : 100;
  const barClass = run.finished ? (failed && !ok ? "fail" : "ok") : "";
  const device = run.deviceName || "the device";

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && run.finished && onClose()}>
      <div className="dialog-box" role="dialog" aria-modal="true" aria-labelledby="rq-index-title" style={{ width: 560, maxWidth: "calc(100vw - 32px)" }}>
        <div className="dialog-head">
          <span className="dialog-icon">
            {run.finished ? run.cancelled ? <Ban size={18} /> : <CheckCircle2 size={18} /> : <Loader2 size={18} className="spin" />}
          </span>
          <div className="dialog-title" id="rq-index-title">
            {!run.finished ? "Indexing questions…" : run.cancelled ? "Indexing cancelled" : total ? "Indexing complete" : "Nothing to index"}
          </div>
        </div>

        <div className="dialog-message" style={{ marginBottom: 12 }}>
          {!run.finished
            ? `Reading and indexing ${total} question file(s) for ${device}. You can continue once this finishes.`
            : !total
              ? "None of the selected files can be indexed."
              : `${ok} of ${total} question file(s) indexed for ${device}${failed ? `, ${failed} failed` : ""}${cancelled ? `, ${cancelled} cancelled` : ""}. ${ok ? "Click Generate answers to read the questions and draft every answer." : ""}`}
        </div>

        {total > 0 && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: "var(--ink-500)", marginBottom: 6 }}>
              <span>
                {done} of {total} processed
              </span>
              <span>{pct}%</span>
            </div>
            <div className={`kb-bar ${barClass}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <span style={{ width: `${Math.max(pct, run.finished ? 100 : 3)}%` }} />
            </div>

            <div className="slim-scroll" style={{ marginTop: 12, maxHeight: 220, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 10 }}>
              {run.rows.map((r, i) => (
                <div
                  key={`${r.name}-${i}`}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderBottom: i < run.rows.length - 1 ? "1px solid var(--border)" : 0, fontSize: 13 }}
                >
                  <FileText size={14} color="var(--ink-400)" style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={r.error ?? r.name}>
                    {r.name}
                    {r.error && <div style={{ fontSize: 11.5, color: "var(--red-600)", whiteSpace: "normal" }}>{r.error}</div>}
                  </span>
                  <span className={`kb-stage ${r.state === "indexed" ? "done" : r.state === "failed" ? "failed" : ""}`}>
                    {r.state === "queued" && "Queued"}
                    {r.state === "indexing" && (<><Loader2 size={13} className="spin" /> Indexing</>)}
                    {r.state === "indexed" && (<><CheckCircle2 size={13} /> Indexed</>)}
                    {r.state === "failed" && (<><XCircle size={13} /> Failed</>)}
                    {r.state === "cancelled" && (<><Ban size={13} /> Cancelled</>)}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}

        {run.skipped.length > 0 && (
          <div style={{ marginTop: 10, fontSize: 12, color: "var(--amber-600)" }}>
            Skipped: {run.skipped.slice(0, 4).join("; ")}
            {run.skipped.length > 4 ? ` …and ${run.skipped.length - 4} more` : ""}
          </div>
        )}

        <div className="dialog-actions" style={{ marginTop: 16 }}>
          {run.finished ? (
            ok && onGenerate ? (
              <>
                <button className="btn btn-secondary" onClick={onClose}>
                  Close
                </button>
                <button className="btn btn-primary" onClick={onGenerate}>
                  <Sparkles size={15} /> Generate answers
                </button>
              </>
            ) : (
              <button className="btn btn-primary" onClick={onClose}>
                Continue
              </button>
            )
          ) : (
            <>
              <button className="btn btn-secondary" onClick={onCancel} title="Stop indexing — files already being read finish, the rest are skipped">
                Cancel
              </button>
              <button className="btn btn-primary" disabled>
                <Loader2 size={15} className="spin" /> Indexing…
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
