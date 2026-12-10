import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Download, FileText, Loader2, PenLine, Send, Sparkles, Upload, X } from "lucide-react";
import { api, type SubmissionState } from "../api/client";
import type { RegulatoryDecision } from "../data/types";
import { formatDate, formatDateTime } from "../utils/formatDate";
import { markdownToHtml, markdownToWordBlob } from "../utils/markdown";
import GenerationLoader from "./GenerationLoader";
import { confirmDialog } from "./ConfirmDialog";

/**
 * Bottom of an authority's decision box. When the assessment says the change
 * must go to FDA (510(k) / PMA supplement) or to the EU notified body, this
 * lets the user prepare that document: write it, upload it, or generate it
 * with AI — then edit, save versions, download, and record the submission.
 *
 * Nothing is sent to a regulator from the app: the final document goes through
 * the FDA CDRH Portal (eSTAR) / the notified body's portal after RA sign-off.
 */

const NEEDS_DOCUMENT = ["Submission required", "Notification required"];

function marketOf(d: { authority?: string; region?: string }): "US" | "EU" | null {
  const t = `${d.authority ?? ""} ${d.region ?? ""}`;
  if (/\bFDA\b|United States|\bUSA?\b/i.test(t)) return "US";
  if (/\bMDR\b|European|\bEU\b|notified body/i.test(t)) return "EU";
  return null;
}

const ORIGIN_LABEL = { "ai-generated": "AI-generated", written: "written", uploaded: "uploaded", edited: "edited" } as const;

type Mode = "closed" | "choose" | "generating" | "uploading" | "editor";

export function SubmissionAction({ changeId, decision }: { changeId: string; decision: RegulatoryDecision }) {
  const market = marketOf(decision);
  const needed = !!market && NEEDS_DOCUMENT.includes(decision.decision);
  const [state, setState] = useState<SubmissionState | null>(null);
  const [mode, setMode] = useState<Mode>("closed");
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [showRecord, setShowRecord] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!needed) return;
    api
      .listSubmissions(changeId)
      .then((all) => setState(all.find((s) => s.market === market) ?? null))
      .catch(() => setState(null));
  }, [changeId, market, needed]);

  // Seconds counter for the generation loader.
  useEffect(() => {
    if (mode !== "generating") return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [mode]);

  if (!needed || !market) return null;

  const isUS = market === "US";
  const target = isUS ? "FDA" : "the notified body";
  const buttonLabel = isUS ? "Prepare FDA submission" : "Prepare notified body notification";
  const title = state?.title ?? (isUS ? "510(k) submission for a device change — draft" : "Notification of substantial change to the notified body — draft");
  const latest = state?.versions[state.versions.length - 1];

  const applyState = (s: SubmissionState) => {
    setState(s);
    setText(s.content ?? "");
    setDirty(false);
    setTab("edit");
    setMode("editor");
  };

  const run = async (m: Mode, fn: () => Promise<SubmissionState>) => {
    setError(null);
    setMode(m);
    try {
      applyState(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setMode(state?.content ? "editor" : "choose");
    }
  };

  const generate = async () => {
    if (
      dirty &&
      !(await confirmDialog({
        title: "Replace your unsaved changes?",
        message: "A new AI draft will replace the text in the editor. Your saved versions are kept.",
        confirmLabel: "Generate new draft",
        danger: true,
      }))
    )
      return;
    run("generating", () => api.generateSubmission(changeId, market));
  };
  const upload = (file: File) => run("uploading", () => api.uploadSubmission(changeId, market, file));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const origin = state?.versions.length ? "edited" : "written";
      applyState(await api.saveSubmission(changeId, market, text, origin));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };
  const download = (kind: "doc" | "md") => {
    const base = `${changeId}-${state?.docType ?? market}-v${latest?.version ?? 0}`;
    const blob = kind === "doc" ? markdownToWordBlob(text, title) : new Blob([text], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${base}.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div style={{ borderTop: "1px solid var(--border, #e5e7eb)", marginTop: 12, paddingTop: 12 }}>
      {/* Footer of the decision box */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div style={{ fontSize: 13 }}>
          <strong style={{ color: "var(--ink-900)" }}>Next step:</strong>{" "}
          {isUS ? "prepare the submission to FDA" : "notify the notified body before implementing the change"}
          {latest && (
            <div style={{ fontSize: 12, color: "var(--ink-500)" }}>
              Draft v{latest.version} · {ORIGIN_LABEL[latest.origin]} · saved {formatDateTime(latest.savedAt)}
            </div>
          )}
          {state?.submitted && (
            <div style={{ fontSize: 12, color: "var(--green-600, #16a34a)", display: "flex", alignItems: "center", gap: 4 }}>
              <CheckCircle2 size={13} /> Submitted {formatDate(state.submitted.submittedOn)} · ref {state.submitted.reference} · by {state.submitted.submittedBy}
            </div>
          )}
        </div>
        {mode === "closed" && (
          <button
            className="btn btn-primary"
            onClick={() => (state?.content ? applyState(state) : setMode("choose"))}
          >
            <Send size={15} /> {state?.content ? "Open draft" : buttonLabel}
          </button>
        )}
        {mode !== "closed" && mode !== "generating" && mode !== "uploading" && (
          <button className="btn btn-secondary" onClick={() => setMode("closed")} disabled={busy}>
            <X size={15} /> Close
          </button>
        )}
      </div>

      {error && <div style={{ color: "var(--red-600, #dc2626)", fontSize: 13, marginTop: 8 }}>{error}</div>}

      {/* Step 1: how to create it */}
      {mode === "choose" && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{title.replace(/ — draft$/, "")}: how do you want to create it?</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
            <OptionCard icon={<PenLine size={18} />} title="Write it" text="Start from an empty editor." onClick={() => { setText(""); setDirty(false); setTab("edit"); setMode("editor"); }} />
            <OptionCard icon={<Upload size={18} />} title="Upload a document" text="PDF, Word or text — its text becomes the draft." onClick={() => fileInput.current?.click()} />
            <OptionCard icon={<Sparkles size={18} />} title="Generate with AI" text={`Draft it from this assessment and the product records for ${target}.`} onClick={generate} highlight />
          </div>
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,.docx,.txt,.md"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) upload(f);
            }}
          />
        </div>
      )}

      {/* Loaders (centred) */}
      <GenerationLoader
        starting={mode === "generating" || mode === "uploading"}
        title={mode === "generating" ? `Generating the ${isUS ? "FDA" : "notified body"} draft… ${elapsed}s` : "Reading the uploaded document…"}
        note={mode === "generating" ? "Written from the assessment, the regulatory decision, risk impact and product records. Usually 30–60 seconds." : ""}
        allowBackground={false}
      />

      {/* Step 2: edit / preview / save / download / record */}
      {mode === "editor" && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
            <div style={{ display: "flex", gap: 4 }}>
              {(["edit", "preview"] as const).map((t) => (
                <button key={t} className={tab === t ? "btn btn-primary" : "btn btn-secondary"} style={{ padding: "4px 12px" }} onClick={() => setTab(t)}>
                  {t === "edit" ? "Edit" : "Preview"}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button className="btn btn-secondary" onClick={generate} disabled={busy} title="Replace with a new AI draft">
                <Sparkles size={15} /> {state?.content ? "Regenerate" : "Generate with AI"}
              </button>
              <button className="btn btn-secondary" onClick={() => fileInput.current?.click()} disabled={busy}>
                <Upload size={15} /> Upload
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.docx,.txt,.md"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) upload(f);
                }}
              />
            </div>
          </div>

          {tab === "edit" ? (
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setDirty(true);
              }}
              rows={22}
              placeholder={`Write the ${isUS ? "FDA submission" : "notified body notification"} here (Markdown supported: # headings, - lists, | tables |).`}
              style={{
                width: "100%", padding: 12, borderRadius: 8, border: "1px solid var(--border, #d1d5db)",
                background: "transparent", color: "inherit", fontFamily: "ui-monospace, Consolas, monospace", fontSize: 12.5, lineHeight: 1.55,
              }}
            />
          ) : (
            <div
              className="md-preview"
              style={{ border: "1px solid var(--border, #d1d5db)", borderRadius: 8, padding: "8px 16px", maxHeight: 520, overflow: "auto", fontSize: 13.5, lineHeight: 1.6 }}
              // Safe: markdownToHtml escapes all text before adding tags.
              dangerouslySetInnerHTML={{ __html: markdownToHtml(text) || "<p><em>Nothing to preview yet.</em></p>" }}
            />
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button className="btn btn-primary" onClick={save} disabled={busy || !text.trim() || (!dirty && !!state?.content)}>
                {busy ? <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} /> : <FileText size={15} />} Save draft
              </button>
              <button className="btn btn-secondary" onClick={() => download("doc")} disabled={!text.trim()}>
                <Download size={15} /> Word
              </button>
              <button className="btn btn-secondary" onClick={() => download("md")} disabled={!text.trim()}>
                <Download size={15} /> .md
              </button>
            </div>
            <button className="btn btn-secondary" onClick={() => setShowRecord((v) => !v)} disabled={!state?.versions.length || dirty}>
              <CheckCircle2 size={15} /> Record as submitted
            </button>
          </div>
          {dirty && <div style={{ fontSize: 12, color: "var(--amber-600, #d97706)", marginTop: 4 }}>Unsaved changes.</div>}

          {showRecord && state && (
            <RecordForm
              target={target}
              onCancel={() => setShowRecord(false)}
              onSubmit={async (body) => {
                const s = await api.recordSubmission(changeId, market, body);
                setState(s);
                setShowRecord(false);
              }}
            />
          )}

          <div style={{ fontSize: 11.5, color: "var(--ink-400)", marginTop: 10, lineHeight: 1.5 }}>
            Every save is kept as a version in the audit trail. AI drafts contain [TO BE COMPLETED] placeholders for anything not in
            the records — a qualified regulatory affairs reviewer must complete and approve the document. The app does not send it:
            {isUS
              ? " 510(k)s are submitted in the FDA eSTAR format through the CDRH Portal."
              : " submit it through your notified body's portal or agreed channel."}
          </div>
        </div>
      )}
    </div>
  );
}

function OptionCard({ icon, title, text, onClick, highlight }: { icon: ReactNode; title: string; text: string; onClick: () => void; highlight?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        textAlign: "left", padding: 14, borderRadius: 10, cursor: "pointer", color: "inherit", font: "inherit",
        background: highlight ? "var(--brand-light, rgba(37,99,235,0.08))" : "transparent",
        border: `1px solid ${highlight ? "var(--brand, #2563eb)" : "var(--border, #d1d5db)"}`,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, color: "var(--ink-900)", marginBottom: 4 }}>
        {icon} {title}
      </div>
      <div style={{ fontSize: 12.5, color: "var(--ink-500)" }}>{text}</div>
    </button>
  );
}

function RecordForm({
  target,
  onSubmit,
  onCancel,
}: {
  target: string;
  onSubmit: (b: { reference: string; submittedOn: string; submittedBy: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [reference, setReference] = useState("");
  const [submittedOn, setSubmittedOn] = useState(new Date().toISOString().slice(0, 10));
  const [submittedBy, setSubmittedBy] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = { padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border, #d1d5db)", background: "transparent", color: "inherit", font: "inherit" };
  const valid = reference.trim().length >= 2 && submittedBy.trim().length >= 2 && !!submittedOn;
  return (
    <div style={{ marginTop: 10, padding: 12, border: "1px solid var(--border, #d1d5db)", borderRadius: 8, fontSize: 13 }}>
      <div style={{ fontWeight: 600, marginBottom: 6 }}>Record the submission to {target} (done outside the app)</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input style={{ ...field, flex: "1 1 200px" }} placeholder="Reference / tracking number" value={reference} onChange={(e) => setReference(e.target.value)} />
        <input style={field} type="date" value={submittedOn} onChange={(e) => setSubmittedOn(e.target.value)} />
        <input style={{ ...field, flex: "1 1 160px" }} placeholder="Submitted by" value={submittedBy} onChange={(e) => setSubmittedBy(e.target.value)} />
      </div>
      {error && <div style={{ color: "var(--red-600, #dc2626)", marginTop: 6 }}>{error}</div>}
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <button
          className="btn btn-primary"
          disabled={!valid || saving}
          onClick={async () => {
            setSaving(true);
            setError(null);
            try {
              await onSubmit({ reference: reference.trim(), submittedOn, submittedBy: submittedBy.trim() });
            } catch (e) {
              setError(e instanceof Error ? e.message : "Couldn't record it.");
              setSaving(false);
            }
          }}
        >
          Record
        </button>
        <button className="btn btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </div>
  );
}
