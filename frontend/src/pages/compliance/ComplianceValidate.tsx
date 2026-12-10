import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowUp, CheckCircle2, FileSpreadsheet, FileText, Folder, Loader2, Paperclip, ShieldCheck, X } from "lucide-react";
import { useApi } from "../../api/useApi";
import { complianceApi, type Characteristics, type ComplianceMeta, type IntakeDocument, type Policy } from "../../api/compliance";
import OfflineNotice from "../../components/OfflineNotice";
import PageLoader from "../../components/PageLoader";
import DropOverlay from "../../components/DropOverlay";
import { readDroppedFiles } from "../../utils/dropFiles";
import "./compliance.css";
import Select from "../../components/Select";

// Keep in sync with backend/src/utils/documentText.ts and middleware/uploadDocuments.ts (uploadIntakeFiles)
const ACCEPTED = [".pdf", ".doc", ".docx", ".rtf", ".odt", ".pptx", ".xlsx", ".csv", ".txt", ".md"];
const MAX_FILE_MB = 25;
const MAX_FILES = 100;
const BATCH = 10;
const MIN_TEXT = 20;
const SKIP_NAMES = /^(_readme|readme|\.ds_store|thumbs\.db|desktop\.ini)/i;
const DIR_ATTRS = { webkitdirectory: "", directory: "" } as Record<string, string>;

const EXAMPLES = [
  "ClearFlow Infusion Pump, model CF-200, FDA Class II, product code FRN. Volumetric pump with software and Wi-Fi drug library updates.",
  "OxiSense pulse oximeter OX-10 — attach its technical file, risk management file and IFU and check them.",
  "Sterile single-use 10 mL piston syringe SD-10, ethylene oxide sterilised, 5-year shelf life.",
  "RhythmGuard pacemaker RG-1, Class III implant with wireless telemetry — check against EU MDR.",
];


const extOf = (n: string) => (n.lastIndexOf(".") === -1 ? "" : n.slice(n.lastIndexOf(".")).toLowerCase());
const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

interface Picked {
  key: string;
  file: File;
  path: string;
}



type Step = { label: string; state: "done" | "active" };

/** Short policy names shown in the header dropdown. */
const POLICY_NAME: Record<string, string> = { "US-FDA": "US FDA", "EU-MDR": "EU MDR" };

/** Used only to keep the page (header, options, composer) on screen when the settings can't load. */
const FALLBACK_META: ComplianceMeta = {
  policies: [
    { value: "US-FDA", label: "US FDA", classes: ["I", "II", "III"] },
    { value: "EU-MDR", label: "EU MDR", classes: ["I", "IIa", "IIb", "III"] },
  ],
  docTypes: [],
  certTypes: [],
  characteristics: [],
  rules: { "US-FDA": [], "EU-MDR": [] },
  sources: { "US-FDA": { live: [], local: [] }, "EU-MDR": { live: [], local: [] }, standards: "" },
};

export default function ComplianceValidate() {
  const meta = useApi(complianceApi.meta);
  if (meta.error) return <Composer meta={FALLBACK_META} loadError={meta.error} onRetry={meta.reload} />;
  if (!meta.data) return <PageLoader />;
  return <Composer meta={meta.data} />;
}

function Composer({ meta, loadError, onRetry }: { meta: ComplianceMeta; loadError?: string; onRetry?: () => void }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const policy: Policy = params.get("policy") === "EU-MDR" ? "EU-MDR" : "US-FDA";
  const policyMeta = meta.policies.find((p) => p.value === policy)!;
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Picked[]>([]);
  const [notices, setNotices] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [sent, setSent] = useState<{ text: string; files: string[] } | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const busy = !!sent && !error;

  const setPolicy = (p: string) => {
    const next = new URLSearchParams(params);
    next.set("policy", p);
    setParams(next, { replace: true });
  };


  // Grow the input with its content, like the change-request composer.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [text]);

  const addFiles = (items: { file: File; path: string }[]) => {
    const skipped: string[] = [];
    const next = [...files];
    for (const { file, path } of items) {
      if (SKIP_NAMES.test(file.name)) continue;
      if (!ACCEPTED.includes(extOf(file.name))) skipped.push(`${path}: unsupported type`);
      else if (file.size > MAX_FILE_MB * 1048576) skipped.push(`${path}: larger than ${MAX_FILE_MB} MB`);
      else if (next.some((x) => x.path === path && x.file.size === file.size)) skipped.push(`${path}: already attached`);
      else if (next.length >= MAX_FILES) skipped.push(`${path}: at most ${MAX_FILES} files`);
      else next.push({ key: `${path}:${file.size}`, file, path });
    }
    setFiles(next);
    setNotices(skipped);
  };

  const onPick = (list: FileList | null) => {
    if (!list) return;
    addFiles(Array.from(list).map((f) => ({ file: f, path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name })));
  };

  const onDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (!busy) addFiles(await readDroppedFiles(e.dataTransfer));
  };

  const hasInput = text.trim().length >= MIN_TEXT || files.length > 0;
  const canSubmit = hasInput && !busy && !loadError;
  const hint = loadError
    ? "Can't validate until the server is reachable"
    : !hasInput
    ? `Write the product / document details (${MIN_TEXT}+ characters) or attach documents`
    : `${files.length} file(s) · Enter to validate, Shift+Enter for a new line`;

  const step = (label: string) => setSteps((s) => [...s.map((x) => ({ ...x, state: "done" as const })), { label, state: "active" }]);

  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    setSteps([]);
    setSent({ text: text.trim(), files: files.map((f) => f.path) });
    try {
      const all = files.map((f) => f.file);
      const batches: File[][] = [];
      for (let i = 0; i < all.length; i += BATCH) batches.push(all.slice(i, i + BATCH));
      if (!batches.length) batches.push([]);

      let productId: string | null = null;
      let created = false;
      let matchedBy: string | null = null;
      let chars: Characteristics = {};
      // Device class always comes from the input / product record (no manual override).
      let cls: string | null = null;
      const documents: IntakeDocument[] = [];
      for (let b = 0; b < batches.length; b++) {
        step(
          b === 0
            ? all.length
              ? `Reading ${all.length} document(s) and identifying the product…`
              : "Reading the details and identifying the product…"
            : `Indexing documents ${b * BATCH + 1}–${b * BATCH + batches[b].length} of ${all.length}…`,
        );
        const r = await complianceApi.intake({ policy, text: b === 0 ? text.trim() : "", files: batches[b], productId, deviceClass: null });
        if (b === 0) {
          productId = r.product.id;
          created = r.created;
          matchedBy = r.matchedBy;
          cls = r.deviceClass;
          step(`${r.created ? "New product created" : "Product found"}: ${r.product.name}${r.product.model ? ` (${r.product.model})` : ""}`);
        }
        documents.push(...r.documents);
        chars = Object.fromEntries(Object.entries(r.characteristics).map(([k, v]) => [k, v || !!chars[k]]));
      }
      step(`Validating against ${policyMeta.label} with live regulation data…`);
      const v = await complianceApi.run(
        productId!,
        chars,
        policy,
        cls && policyMeta.classes.includes(cls) ? cls : null,
        { created, matchedBy, documents },
        documents.map((d) => d.documentId), // only what was submitted now
      );
      navigate(`/compliance/validations/${v.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Validation failed.");
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const shownFiles = files.slice(0, 12);

  return (
    <>
    {/* Header bar: title + class (same 72px bar as other pages) */}
    <div className="page-header" style={{ marginBottom: 0 }}>
      <div className="topbar-title">New validation</div>
      <div className="topbar-actions">
        <Select aria-label="Policy" icon={ShieldCheck} className="header-select" value={policy} disabled={busy} onChange={(e) => setPolicy(e.target.value)}>
          {meta.policies.map((p) => (
            <option key={p.value} value={p.value}>{POLICY_NAME[p.value] ?? p.label}</option>
          ))}
        </Select>
      </div>
    </div>
    <DropOverlay
      disabled={busy || !!loadError}
      onDrop={async (dt) => addFiles(await readDroppedFiles(dt))}
      title="Drop documents or a folder to validate"
      hint={`Technical file, risk file, IFU… (${ACCEPTED.join(", ")} · ${MAX_FILE_MB} MB each)`}
    />
    <div style={{ display: "flex", flexDirection: "column", minHeight: "calc(100vh - 120px)", maxWidth: 860, width: "100%", margin: "0 auto" }}>
      <div style={{ marginTop: 12 }} />

      {/* Middle: welcome / progress */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", padding: "24px 0" }}>
        {loadError && !sent ? (
          <OfflineNotice error={loadError} what="the validation settings" onRetry={onRetry} />
        ) : sent ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div
              style={{
                alignSelf: "flex-end", maxWidth: "80%", background: "var(--brand-light)", border: "1px solid var(--blue-100)",
                borderRadius: "16px 16px 4px 16px", padding: "12px 16px", fontSize: 14, lineHeight: 1.6, color: "var(--ink-900)", whiteSpace: "pre-wrap",
              }}
            >
              {sent.text || <em style={{ color: "var(--ink-500)" }}>(no text — see attached documents)</em>}
              {sent.files.length > 0 && (
                <div style={{ marginTop: 8, fontSize: 12.5, color: "var(--ink-500)", display: "flex", alignItems: "flex-start", gap: 5 }}>
                  <Paperclip size={13} style={{ marginTop: 3, flexShrink: 0 }} />
                  {sent.files.length <= 6 ? sent.files.join(", ") : `${sent.files.slice(0, 5).join(", ")} and ${sent.files.length - 5} more`}
                </div>
              )}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <span style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--green-600)", color: "var(--on-chart)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                <ShieldCheck size={15} />
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, color: "var(--ink-700)", paddingTop: 5 }}>
                {steps.map((s, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, color: s.state === "done" ? "var(--ink-500)" : "var(--ink-900)" }}>
                    {s.state === "done" || error ? <CheckCircle2 size={15} style={{ color: "var(--green-600)" }} /> : <Loader2 size={15} className="spin" />}
                    {s.label}
                  </div>
                ))}
                {!error && <div style={{ fontSize: 12, color: "var(--ink-400)" }}>This usually takes 30–90 seconds, longer for big folders.</div>}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ textAlign: "center" }}>
            <div style={{ width: 48, height: 48, borderRadius: 14, background: "var(--green-100)", color: "var(--green-600)", display: "grid", placeItems: "center", margin: "0 auto 14px" }}>
              <ShieldCheck size={22} />
            </div>
            <h1 className="page-title" style={{ margin: 0 }}>Is this product compliant?</h1>
            <p className="page-subtitle" style={{ marginTop: 6 }}>
              Write the product and document details, or attach the documents (or a whole folder). We'll find or create the product, sort the
              documents and validate them against {policyMeta.label}.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10, marginTop: 22, textAlign: "left" }}>
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => {
                    setText(ex);
                    if (/EU MDR/.test(ex)) setPolicy("EU-MDR");
                    textRef.current?.focus();
                  }}
                  className="example-chip"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom: composer */}
      <div style={{ position: "sticky", bottom: 16 }}>
        {(error || notices.length > 0) && (
          <div className="alert-box" style={{ marginBottom: 8 }}>
            <AlertTriangle />
            <div>
              {error && (
                <div>
                  {error}{" "}
                  <button className="link-btn" onClick={() => { setSent(null); setSteps([]); setError(null); }}>Edit and try again</button>
                </div>
              )}
              {notices.slice(0, 6).map((m) => <div key={m}>{m}</div>)}
              {notices.length > 6 && <div>…and {notices.length - 6} more skipped</div>}
            </div>
          </div>
        )}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          style={{
            background: "var(--white)", border: `1.5px ${dragOver ? "dashed var(--brand)" : "solid var(--border)"}`, borderRadius: 20,
            boxShadow: "var(--shadow-pop)", padding: "10px 12px 10px 14px",
          }}
        >
          {files.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8, maxHeight: 140, overflowY: "auto" }}>
              {shownFiles.map((f) => {
                const isSheet = [".xlsx", ".csv"].includes(extOf(f.file.name));
                return (
                  <span
                    key={f.key}
                    title={f.path}
                    style={{
                      display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 8px 6px 10px", background: "var(--ink-50)",
                      border: "1px solid var(--border)", borderRadius: 10, fontSize: 12.5,
                    }}
                  >
                    {isSheet ? <FileSpreadsheet size={14} color="var(--green-600)" /> : <FileText size={14} color="var(--red-600)" />}
                    <span style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.path}</span>
                    <span style={{ color: "var(--ink-400)" }}>{size(f.file.size)}</span>
                    {!busy && (
                      <X size={14} style={{ cursor: "pointer", color: "var(--ink-400)" }} aria-label={`Remove ${f.path}`} onClick={() => setFiles((all) => all.filter((x) => x.key !== f.key))} />
                    )}
                  </span>
                );
              })}
              {files.length > shownFiles.length && (
                <span style={{ fontSize: 12.5, color: "var(--ink-500)", alignSelf: "center" }}>
                  +{files.length - shownFiles.length} more ·{" "}
                  {!busy && <button className="link-btn" onClick={() => setFiles([])}>clear all</button>}
                </span>
              )}
            </div>
          )}

          <textarea
            ref={textRef}
            rows={1}
            value={text}
            maxLength={100000}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Write the product / document details — e.g. “ClearFlow Infusion Pump CF-200, Class II, product code FRN, software controlled…” — or paste a document's text"
            style={{
              width: "100%", border: "none", outline: "none", resize: "none", background: "transparent", fontSize: 14.5, lineHeight: 1.55,
              padding: "6px 2px", minHeight: 28, boxShadow: "none", fontFamily: "inherit", color: "var(--ink-900)",
            }}
          />

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 4 }}>
            <button
              type="button"
              title={`Attach documents (${ACCEPTED.join(", ")} · ${MAX_FILE_MB} MB each)`}
              aria-label="Attach documents"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              className="icon-btn"
            >
              <Paperclip size={16} />
            </button>
            <button
              type="button"
              title="Attach a folder"
              aria-label="Attach a folder"
              disabled={busy}
              onClick={() => folderInput.current?.click()}
              className="icon-btn"
            >
              <Folder size={16} />
            </button>
            <input ref={fileInput} type="file" multiple hidden accept={ACCEPTED.join(",")} onChange={(e) => { onPick(e.target.files); e.target.value = ""; }} />
            <input ref={folderInput} type="file" multiple hidden {...DIR_ATTRS} onChange={(e) => { onPick(e.target.files); e.target.value = ""; }} />

            <span style={{ flex: 1, fontSize: 12, color: "var(--ink-400)", textAlign: "right" }}>{hint}</span>

            <button
              type="button"
              aria-label="Validate"
              disabled={!canSubmit}
              onClick={submit}
              className="send-btn"
              style={{
                width: 36, height: 36, borderRadius: "50%", border: "none", background: canSubmit ? "var(--brand-solid)" : "var(--ink-200)", color: "#fff",
                display: "grid", placeItems: "center", cursor: canSubmit ? "pointer" : "not-allowed",
              }}
            >
              <ArrowUp size={18} />
            </button>
          </div>
        </div>
      </div>
      <style>{"@keyframes spin{to{transform:rotate(360deg)}} .spin{animation:spin 1s linear infinite}"}</style>
    </div>
    </>
  );
}