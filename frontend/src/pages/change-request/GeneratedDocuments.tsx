import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, Download, FileText, Loader2, Pencil, Eye, RefreshCw, Sparkles, Save } from "lucide-react";
import ChangeRequestHeader from "../../components/ChangeRequestHeader";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import LoadState from "../../components/LoadState";
import { Pill } from "../../components/Pill";
import { confirmDialog } from "../../components/ConfirmDialog";
import GenerationLoader from "../../components/GenerationLoader";
import { api, type GeneratedDoc, type GeneratedDocList, type GeneratedDocSummary } from "../../api/client";
import type { ChangeRequestDetail } from "../../data/types";
import { markdownToHtml, markdownToWordBlob } from "../../utils/markdown";
import { formatDateTime } from "../../utils/formatDate";
import Select from "../../components/Select";

const POLL_MS = 4000;
const GROUPS: GeneratedDocSummary["group"][] = ["Clinical evaluation", "Technical documentation", "Risk management", "Post-market"];

export default function GeneratedDocuments() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <GeneratedDocumentsView id={id} detail={detail} />}</WithChangeRequest>;
}

function statusPill(d: GeneratedDocSummary) {
  if (d.status === "queued") return <Pill color="amber">Queued</Pill>;
  if (d.status === "generating") return <Pill color="blue"><Loader2 size={11} className="spin" /> Generating…</Pill>;
  if (d.status === "failed") return <Pill color="red">Failed</Pill>;
  if (d.status === "draft") return d.outOfDate ? <Pill color="amber">Draft v{d.latestVersion} · out of date</Pill> : <Pill color="green">Draft v{d.latestVersion}</Pill>;
  return <Pill color="gray">Not generated</Pill>;
}

function GeneratedDocumentsView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const [list, setList] = useState<GeneratedDocList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [params] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(params.get("doc"));
  const [showNa, setShowNa] = useState(false);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      setList(await api.listGeneratedDocs(id));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load the documents.");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const busy = (list?.documents ?? []).some((d) => d.status === "queued" || d.status === "generating");
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [busy, load]);

  const generate = async (types: string[]) => {
    setActionError(null);
    const na = (list?.documents ?? []).filter((d) => types.includes(d.type) && d.level === "not-applicable");
    let confirmNa = false;
    if (na.length) {
      confirmNa = await confirmDialog({
        title: `Generate ${na.map((d) => d.code).join(", ")} anyway?`,
        message: `${na.map((d) => d.levelReason).filter(Boolean).join(" ")} You can still generate it, e.g. for a planned market or reclassification.`,
        confirmLabel: "Generate anyway",
      });
      if (!confirmNa) return;
    }
    setStarting(true);
    try {
      setList(await api.generateDocs(id, types, confirmNa));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Couldn't start generation.");
    } finally {
      setStarting(false);
    }
  };

  const recommended = (list?.documents ?? []).filter((d) => d.level === "recommended" && d.status !== "queued" && d.status !== "generating");
  const current = list?.documents.find((d) => d.type === selected) ?? null;

  return (
    <div>
      <ChangeRequestHeader
        id={id}
        crumb={`Change Request · ${id} — ${detail.title.toUpperCase()}`}
        title="Generated Documents"
        subtitle="AI drafts of the regulatory documents this change affects — built from one set of shared content, so every document says the same thing."
        active="generated-documents"
      />

      <GenerationLoader
        starting={starting}
        items={(list?.documents ?? []).filter((d) => d.status === "queued" || d.status === "generating").map((d) => d.code)}
        current={list?.documents.find((d) => d.status === "generating")?.code ?? null}
      />

      <LoadState loading={!list && !loadError} error={loadError} onRetry={load} compact>
        {list && (
          <>
            <div className="card gen-toolbar">
              <div style={{ fontSize: 13, color: "var(--ink-600)", maxWidth: 720 }}>
                <strong>How it works:</strong> sections marked <span className="src-tag shared">Shared</span> are inserted word-for-word from
                the product's shared content (device description, intended use, classification, BOM, certificates) and this change's
                assessment. Sections marked <span className="src-tag ai">AI</span> are drafted by the AI from the same facts. Anything
                missing appears as <mark>[TO BE COMPLETED: …]</mark>. Edit shared text once on the product page (Products → product →
                Shared content) and every document picks it up.
              </div>
              <button
                className="btn btn-primary"
                disabled={!list.ready || recommended.length === 0}
                onClick={() => generate(recommended.map((d) => d.type))}
                title={list.notReadyReason ?? undefined}
              >
                <Sparkles /> Generate all recommended ({recommended.length})
              </button>
            </div>

            <div className="gen-legend">
              <span><span className="lvl-dot recommended" /> Recommended for this change ({list.documents.filter((d) => d.level === "recommended").length})</span>
              <span><span className="lvl-dot optional" /> Optional — applies to the device, this change doesn't seem to need it ({list.documents.filter((d) => d.level === "optional").length})</span>
              <label className="gen-na-toggle">
                <input type="checkbox" checked={showNa} onChange={(e) => setShowNa(e.target.checked)} /> Show not applicable (
                {list.documents.filter((d) => d.level === "not-applicable").length})
              </label>
              <span className="muted-note">Nothing is generated until you click Generate.</span>
            </div>

            {!list.ready && (
              <div className="alert-box" style={{ marginBottom: 12 }}>
                <AlertTriangle /> {list.notReadyReason}
              </div>
            )}
            {actionError && (
              <div className="alert-box" style={{ marginBottom: 12 }}>
                <AlertTriangle /> {actionError}
              </div>
            )}

            {GROUPS.map((g) => {
              const docs = list.documents.filter((d) => d.group === g && (showNa || d.level !== "not-applicable" || d.latestVersion));
              if (!docs.length) return null;
              return (
                <div key={g}>
                  <div className="card-title" style={{ margin: "18px 0 10px" }}>{g}</div>
                  <div className="gen-grid">
                    {docs.map((d) => (
                      <DocCard
                        key={d.type}
                        d={d}
                        ready={list.ready}
                        selected={selected === d.type}
                        onGenerate={() => generate([d.type])}
                        onOpen={() => setSelected(d.type)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {current && current.latestVersion && (
              <DocViewer key={`${current.type}-${current.latestVersion}`} id={id} summary={current} onSaved={load} />
            )}
          </>
        )}
      </LoadState>
    </div>
  );
}

function DocCard({
  d,
  ready,
  selected,
  onGenerate,
  onOpen,
}: {
  d: GeneratedDocSummary;
  ready: boolean;
  selected: boolean;
  onGenerate: () => void;
  onOpen: () => void;
}) {
  const working = d.status === "queued" || d.status === "generating";
  const shared = d.sections.filter((s) => s.source === "shared").length;
  return (
    <div className={`gen-card level-${d.level}` + (selected ? " selected" : "")}>
      <div className="gen-card-head">
        <span className="gen-code">{d.code}</span>
        {statusPill(d)}
      </div>
      <div className="gen-title">{d.title}</div>
      <div className="muted-note">{d.regulation}</div>
      <div style={{ fontSize: 12.5, color: "var(--ink-600)", margin: "6px 0" }}>{d.purpose}</div>
      {d.level === "recommended" && (
        <div className="gen-recommended">
          <Sparkles size={12} /> Recommended — {d.levelReason}
        </div>
      )}
      {d.level === "optional" && <div className="gen-optional">Optional — not indicated by this change</div>}
      {d.level === "not-applicable" && <div className="gen-na">Not applicable — {d.levelReason}</div>}
      <div className="muted-note">
        {d.sections.length} sections · {shared} shared · {d.sections.length - shared} AI-drafted
      </div>
      {d.outOfDate && d.staleReasons.length > 0 && (
        <div className="muted-note" style={{ color: "var(--amber-600)", marginTop: 4 }}>{d.staleReasons.join(" · ")}</div>
      )}
      {d.error && <div className="muted-note" style={{ color: "var(--red-600)", marginTop: 4 }}>{d.error}</div>}
      <div className="gen-actions">
        <button className="btn btn-secondary" disabled={!ready || working} onClick={onGenerate}>
          {working ? <Loader2 className="spin" /> : d.latestVersion ? <RefreshCw /> : <Sparkles />}
          {working ? "Working…" : d.latestVersion ? "Regenerate" : "Generate"}
        </button>
        <button className="btn btn-primary" disabled={!d.latestVersion} onClick={onOpen}>
          <FileText /> Open
        </button>
      </div>
    </div>
  );
}

function DocViewer({ id, summary, onSaved }: { id: string; summary: GeneratedDocSummary; onSaved: () => void }) {
  const [version, setVersion] = useState<number>(summary.latestVersion!);
  const [doc, setDoc] = useState<GeneratedDoc | null>(null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"preview" | "edit">("preview");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDoc(null);
    api
      .getGeneratedDoc(id, summary.type, version)
      .then((d) => {
        if (cancelled) return;
        setDoc(d);
        setText(d.content);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Couldn't load the document."));
    return () => {
      cancelled = true;
    };
  }, [id, summary.type, version]);

  const html = useMemo(() => markdownToHtml(text), [text]);
  const dirty = doc !== null && text !== doc.content;
  const placeholders = (text.match(/\[TO BE COMPLETED:/g) ?? []).length;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveGeneratedDoc(id, summary.type, text);
      setDoc(saved);
      setVersion(saved.version);
      setMode("preview");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  };

  const download = (kind: "doc" | "md") => {
    const base = `${id}-${summary.code}-v${version}`;
    const blob = kind === "doc" ? markdownToWordBlob(text, `${summary.code} — ${summary.title}`) : new Blob([text], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${base}.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div className="gen-viewer-head">
        <div>
          <div className="card-title">
            {summary.code} — {summary.title}
          </div>
          <div className="muted-note">
            {doc ? `v${doc.version} · ${doc.origin === "edited" ? "edited by RA" : "AI-generated"} · ${formatDateTime(doc.createdAt)}` : "Loading…"}
            {placeholders > 0 && ` · ${placeholders} item${placeholders === 1 ? "" : "s"} to be completed`}
          </div>
        </div>
        <div className="gen-viewer-actions">
          <Select className="inline-select" value={version} onChange={(e) => setVersion(Number(e.target.value))} disabled={dirty}>
            {[...summary.versions].reverse().map((v) => (
              <option key={v.version} value={v.version}>
                v{v.version} · {v.origin === "edited" ? "edited" : "AI"}
              </option>
            ))}
          </Select>
          <div className="view-toggle">
            <button type="button" className={"view-toggle-btn" + (mode === "preview" ? " active" : "")} onClick={() => setMode("preview")}>
              <Eye size={14} /> Preview
            </button>
            <button type="button" className={"view-toggle-btn" + (mode === "edit" ? " active" : "")} onClick={() => setMode("edit")}>
              <Pencil size={14} /> Edit
            </button>
          </div>
          <button className="btn btn-secondary" onClick={() => download("doc")} disabled={!text.trim()}>
            <Download /> Word
          </button>
          <button className="btn btn-secondary" onClick={() => download("md")} disabled={!text.trim()}>
            <Download /> Markdown
          </button>
          {dirty && (
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              <Save /> {saving ? "Saving…" : "Save as new version"}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="alert-box" style={{ margin: "10px 0" }}>
          <AlertTriangle /> {error}
        </div>
      )}

      <div className="gen-section-map">
        {summary.sections.map((s, i) => (
          <span key={i} className={`src-tag ${s.source}`} title={s.source === "shared" ? "Inserted from shared content" : "Drafted by AI"}>
            {i + 1}. {s.heading}
          </span>
        ))}
      </div>

      {!doc ? (
        <LoadState loading inline />
      ) : mode === "edit" ? (
        <textarea className="gen-editor" value={text} onChange={(e) => setText(e.target.value)} spellCheck />
      ) : (
        // Safe: markdownToHtml escapes all text before adding tags.
        <div className="md-preview gen-preview" dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  );
}
