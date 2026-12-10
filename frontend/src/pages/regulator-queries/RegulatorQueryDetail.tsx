import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  UserPen,
} from "lucide-react";
import PageHeader from "../../components/PageHeader";
import LoadState from "../../components/LoadState";
import MiniMarkdown from "../../components/MiniMarkdown";
import ConfidenceGauge from "../../components/ConfidenceGauge";
import { useTypewriter } from "../../components/useTypewriter";
import type { CiteInfo } from "../../components/CiteChip";
import SaveNameDialog from "../../components/SaveNameDialog";
import { useToast } from "../../components/Toast";
import { Pill } from "../../components/Pill";
import { confirmDialog } from "../../components/ConfirmDialog";
import { clockColor, regulatorQueryApi, type QueryItem, type RegulatorQuery } from "../../api/regulatorQueries";
import { formatDate, formatDateTime } from "../../utils/formatDate";
import "./regulatorQueries.css";

const pct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);

type AnswerView = "ai" | "human";

const ORIGIN_LABEL: Record<QueryItem["origin"], string> = {
  regulator: "From regulator",
  "ai-predicted": "AI-predicted",
  manual: "Added manually",
};

/** One record: its questions, AI-drafted answers, review and save. */
export default function RegulatorQueryDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<RegulatorQuery | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const [busyAll, setBusyAll] = useState(false);
  const [busyItems, setBusyItems] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Opened right after uploading the questions (?autogen=1): draft every answer straight away.
  const [params, setParams] = useSearchParams();
  const autogen = params.get("autogen") === "1";

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    regulatorQueryApi
      .get(id)
      .then(async (d) => {
        if (cancelled) return;
        setData(d);
        if (!autogen || d.status === "Saved" || !d.items.some((i) => !i.answer)) return;
        setParams((p) => {
          const n = new URLSearchParams(p);
          n.delete("autogen");
          return n;
        }, { replace: true });
        setBusyAll(true);
        try {
          const next = await regulatorQueryApi.generateAnswers(d.id);
          if (cancelled) return;
          setData(next);
          markFresh(d, next);
          toast.success(`${next.counts.answered} answer${next.counts.answered === 1 ? "" : "s"} drafted`, "Review each answer before saving the response.");
        } catch (e) {
          if (!cancelled) setError(e instanceof Error ? e.message : "Couldn't draft the answers.");
        } finally {
          if (!cancelled) setBusyAll(false);
        }
      })
      .catch((e) => !cancelled && setLoadError(e instanceof Error ? e.message : "Could not load this record."));
    return () => {
      cancelled = true;
    };
    // autogen is read once when the record loads; re-running on its removal would cancel the drafting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, tick]);

  const locked = data?.status === "Saved";
  const anyBusy = busyAll || busyItems.size > 0;

  // Answers drafted in this visit are revealed with a typing effect (they arrive in one block).
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const markFresh = (before: RegulatorQuery, after: RegulatorQuery) => {
    const prev = new Map(before.items.map((i) => [i.id, i.answer]));
    const ids = after.items.filter((i) => i.answer && i.answerOrigin === "ai-generated" && i.answer !== prev.get(i.id)).map((i) => i.id);
    if (ids.length) setFresh((f) => new Set([...f, ...ids]));
  };

  const run = async (fn: () => Promise<RegulatorQuery>, itemId?: string, animate = false) => {
    setError(null);
    if (itemId) setBusyItems((s) => new Set(s).add(itemId));
    try {
      const before = data;
      const next = await fn();
      setData(next);
      if (animate && before) markFresh(before, next);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return false;
    } finally {
      if (itemId)
        setBusyItems((s) => {
          const n = new Set(s);
          n.delete(itemId);
          return n;
        });
    }
  };

  // "AI generated" (default) shows the AI's drafts; "Human edited" shows answers as a person changed them.
  const [view, setView] = useState<AnswerView>("ai");
  const editedCount = (data?.items ?? []).filter((i) => i.answerOrigin === "edited").length;
  const shownView: AnswerView = editedCount ? view : "ai";

  const unanswered = useMemo(() => (data?.items ?? []).filter((i) => !i.answer).map((i) => i.id), [data]);

  const generateAll = async () => {
    if (!data) return;
    const missingOnly = unanswered.length > 0 && unanswered.length < data.items.length;
    if (!missingOnly && data.counts.answered > 0) {
      const ok = await confirmDialog({
        title: "Regenerate all answers?",
        message: "Existing answers — including ones you edited — will be replaced by new AI drafts.",
        confirmLabel: "Regenerate",
      });
      if (!ok) return;
    }
    setBusyAll(true);
    const ok = await run(() => regulatorQueryApi.generateAnswers(data.id, missingOnly ? unanswered : undefined), undefined, true);
    setBusyAll(false);
    if (ok) toast.success("Answers drafted", "Review each answer before saving the response.");
  };

  const remove = async () => {
    if (!data) return;
    const ok = await confirmDialog({ title: `Delete ${data.displayId}?`, message: "This draft and its answers will be deleted.", danger: true, confirmLabel: "Delete" });
    if (!ok) return;
    try {
      await regulatorQueryApi.remove(data.id);
      toast.info(`${data.displayId} deleted`);
      navigate("/regulator-queries/records?view=all");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete.");
    }
  };

  const save = async (name: string, notes: string) => {
    if (!data) return;
    setSaving(true);
    setSaveError(null);
    try {
      setData(await regulatorQueryApi.save(data.id, name, notes));
      setSaveOpen(false);
      toast.success("Response saved", `${data.displayId} saved by ${name}. Saved records are read-only.`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  if (!data) {
    return (
      <LoadState loading={!loadError} error={loadError} onRetry={() => setTick((t) => t + 1)} />
    );
  }

  const gatePct = Math.round(data.confidenceGate * 100);

  return (
    <div>
      <PageHeader
        breadcrumb={`Regulatory Responses / ${data.displayId}`}
        title={data.title}
        action={
          <Link to="/regulator-queries/records" className="btn btn-secondary">
            <ClipboardList /> Saved responses
          </Link>
        }
      />

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="rq-head-meta">
          <span>
            <b>{data.displayId}</b>
          </span>
          <Pill color={data.status === "Saved" ? "green" : "gray"}>{data.status}</Pill>
          {data.mode === "prepare" && <Pill color="purple">AI-predicted questions</Pill>}
          <span>
            Device: <b>{data.productName}</b>
          </span>
          <span>
            Regulator: <b>{data.authority}</b>
          </span>
          {data.regulatorReference && (
            <span>
              Reference: <b>{data.regulatorReference}</b>
            </span>
          )}
          {data.mode === "respond" && (
            <>
              <span>Received: {formatDate(data.receivedOn)}</span>
              <span>Due: {formatDate(data.dueOn)}</span>
              <Pill color={clockColor[data.clock.status]}>
                {data.clock.status}
                {data.clock.daysLeft != null && data.clock.status !== "Overdue" ? ` · ${data.clock.daysLeft} days left` : ""}
                {data.clock.status === "Overdue" ? ` · ${Math.abs(data.clock.daysLeft ?? 0)} days` : ""}
              </Pill>
            </>
          )}
        </div>
        {data.sourceFileName && (
          <div className="rq-help">Uploaded letter: {data.sourceFileName}</div>
        )}
        {data.status === "Saved" && (
          <div className="rq-help">
            Saved by <b>{data.savedBy}</b> on {formatDateTime(data.savedAt)}
            {data.notes ? ` — “${data.notes}”` : ""}. Saved records are read-only.
          </div>
        )}
        {data.sourceText && (
          <details style={{ marginTop: 10 }}>
            <summary style={{ cursor: "pointer", fontSize: 13, color: "var(--ink-500)", fontWeight: 600 }}>Show the regulator's letter</summary>
            <div className="rq-letter">{data.sourceText}</div>
          </details>
        )}
      </div>

      {data.productDocumentCount === 0 && (
        <div className="alert-box" style={{ marginBottom: 12 }}>
          <AlertTriangle />
          <span>
            {data.productName} has no documents on file, so answers can't cite any evidence.{" "}
            <Link to={`/products/${data.productId}`}>Upload its technical documentation</Link> first for useful answers.
          </span>
        </div>
      )}

      <div className="rq-toolbar">
        <span className="rq-help" style={{ marginTop: 0 }}>
          {data.counts.answered} of {data.counts.questions} answered
          {data.counts.needsReview > 0 && (
            <>
              {" · "}
              <span style={{ color: "var(--amber-600)", fontWeight: 600 }}>{data.counts.needsReview} need review</span>
            </>
          )}
        </span>
        <div className="rq-view-toggle" role="radiogroup" aria-label="Answers to show">
          <button
            type="button"
            role="radio"
            aria-checked={shownView === "ai"}
            className={shownView === "ai" ? "on" : ""}
            onClick={() => setView("ai")}
          >
            <Sparkles size={14} /> AI generated
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={shownView === "human"}
            className={shownView === "human" ? "on" : ""}
            disabled={editedCount === 0}
            title={editedCount === 0 ? "No answers have been edited by a person yet" : undefined}
            onClick={() => setView("human")}
          >
            <UserPen size={14} /> Human edited
            {editedCount > 0 && <span className="rq-view-count">{editedCount}</span>}
          </button>
        </div>
        <span className="spacer" />
        {!locked && (
          <>
            <button className="btn btn-secondary" disabled={anyBusy || data.items.length === 0} onClick={generateAll}>
              {busyAll ? <Loader2 className="spin" /> : <Sparkles />}
              {busyAll
                ? "Drafting answers…"
                : unanswered.length === data.items.length
                  ? "Generate all answers"
                  : unanswered.length > 0
                    ? `Generate ${unanswered.length} missing answer${unanswered.length === 1 ? "" : "s"}`
                    : "Regenerate all answers"}
            </button>
            <button className="btn btn-primary" disabled={anyBusy} onClick={() => { setSaveError(null); setSaveOpen(true); }}>
              <Save /> Save
            </button>
            <button className="btn btn-ghost" disabled={anyBusy} onClick={remove} title="Delete this draft">
              <Trash2 />
            </button>
          </>
        )}
      </div>

      {error && (
        <div className="alert-box" style={{ marginBottom: 12 }}>
          <AlertTriangle />
          <span>{error}</span>
        </div>
      )}

      {data.items.map((item) => (
        <ItemCard
          key={item.id}
          item={item}
          gate={data.confidenceGate}
          gatePct={gatePct}
          locked={locked}
          busy={busyItems.has(item.id) || busyAll}
          disabled={anyBusy}
          animate={fresh.has(item.id)}
          view={shownView}
          onShowHuman={() => setView("human")}
          onGenerate={() => run(() => regulatorQueryApi.generateAnswers(data.id, [item.id]), item.id, true)}
          onEdit={async (patch) => {
            const ok = await run(() => regulatorQueryApi.editItem(data.id, item.id, patch), item.id);
            if (ok && patch.answer !== undefined) setView("human"); // show the edit that was just saved
            return ok;
          }}
        />
      ))}

      <SaveNameDialog open={saveOpen} busy={saving} error={saveError} onCancel={() => setSaveOpen(false)} onSave={save} />
      <style>{"@keyframes spin{to{transform:rotate(360deg)}} .spin{animation:spin 1s linear infinite}"}</style>
    </div>
  );
}

function ItemCard({
  item,
  gate,
  gatePct,
  locked,
  busy,
  disabled,
  animate,
  view,
  onShowHuman,
  onGenerate,
  onEdit,
}: {
  item: QueryItem;
  view: AnswerView;
  onShowHuman: () => void;
  /** Reveal the answer with a typing effect (just drafted). */
  animate?: boolean;
  gate: number;
  gatePct: number;
  locked: boolean;
  busy: boolean;
  disabled: boolean;
  onGenerate: () => Promise<boolean>;
  onEdit: (patch: { answer?: string; reviewed?: boolean }) => Promise<boolean>;
}) {
  const [editA, setEditA] = useState<string | null>(null);
  const [openSources, setOpenSources] = useState(false);

  const flagged = Boolean(item.answer) && !item.reviewed && (item.confidence ?? 0) < gate;
  const cited = new Set(item.citations.map((c) => c.n));

  // In the "AI generated" view an edited answer shows the AI's original draft instead.
  const edited = item.answerOrigin === "edited";
  const showAiOriginal = view === "ai" && edited && Boolean(item.aiAnswer);
  const aiMissing = view === "ai" && edited && !item.aiAnswer;
  const text = showAiOriginal ? item.aiAnswer! : item.answer ?? "";
  const asAi = showAiOriginal || item.answerOrigin === "ai-generated";
  const shownConfidence = showAiOriginal ? item.aiConfidence ?? null : item.confidence;

  const { shown, typing } = useTypewriter(text, Boolean(animate) && editA === null);
  const [flashSrc, setFlashSrc] = useState<number | null>(null);

  // Citation chip: hover previews the source; click opens "Sources searched" at that source.
  const citeInfo = (n: number): CiteInfo | null => {
    const c = item.citations.find((x) => x.n === n);
    if (!c) return null;
    const kind = c.kind === "guidance" ? "Guidance" : c.docType ?? "Device document";
    return { title: c.fileName, meta: `${kind} · match ${pct(c.score)}`, excerpt: c.excerpt, action: "Show in sources" };
  };
  const openSource = (n: number) => {
    setOpenSources(true);
    setFlashSrc(n);
    setTimeout(() => document.getElementById(`rq-src-${item.id}-${n}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    setTimeout(() => setFlashSrc((f) => (f === n ? null : f)), 1800);
  };

  return (
    <div className={`card rq-item${flagged ? " flagged" : ""}`}>
      <div className="rq-item-head">
        <div className="rq-num">{item.n}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="rq-question">{item.question}</div>
          <div className="rq-tags">
            <Pill color={item.origin === "regulator" ? "blue" : item.origin === "ai-predicted" ? "purple" : "gray"}>{ORIGIN_LABEL[item.origin]}</Pill>
            {item.topic && <Pill color="gray">{item.topic}</Pill>}
          </div>
          {item.rationale && <div className="rq-rationale">Why it may be asked: {item.rationale}</div>}
        </div>
      </div>

      <div className="rq-answer">
        {busy && !item.answer ? (
          <div className="rq-help" style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 0 }}>
            <Loader2 size={14} className="spin" /> Drafting the answer from the device's documents…
          </div>
        ) : editA !== null ? (
          <div className="rq-edit">
            <div className="field-label">Edit answer</div>
            <textarea rows={10} value={editA} onChange={(e) => setEditA(e.target.value)} />
            <div className="rq-actions">
              <button
                className="btn btn-primary"
                disabled={disabled}
                onClick={async () => {
                  if (await onEdit({ answer: editA })) setEditA(null);
                }}
              >
                Save answer
              </button>
              <button className="btn btn-secondary" onClick={() => setEditA(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : item.answer ? (
          <>
            <div className="rq-answer-head">
              Answer
              <Pill color={asAi ? "purple" : "blue"}>{asAi ? "AI draft" : "Human edited"}</Pill>
              {item.reviewed && !showAiOriginal && (
                <Pill color="green">
                  <CheckCircle2 size={12} style={{ verticalAlign: -2 }} /> Reviewed
                </Pill>
              )}
            </div>
            {showAiOriginal && (
              <div className="rq-view-note">
                A person edited this answer.{" "}
                <button type="button" className="link-btn" onClick={onShowHuman}>
                  Show the human-edited version
                </button>
              </div>
            )}
            {aiMissing && (
              <div className="rq-view-note">
                The original AI draft wasn't kept for this answer, so the human-edited version is shown.
              </div>
            )}
            <div className="rq-answer-grid">
              <div className="rq-answer-body">
                <MiniMarkdown text={shown} validCites={cited} citeInfo={citeInfo} onCite={openSource} streaming={typing} />
              </div>
              <ConfidenceGauge
                value={shownConfidence}
                gate={gate}
                parts={
                  asAi
                    ? [
                        { label: "AI estimate", value: item.selfConfidence },
                        { label: "Grounded in docs", value: item.grounding },
                      ]
                    : undefined
                }
              />
            </div>
            {flagged && (
              <div className="rq-flag-note">
                <AlertTriangle size={14} /> Confidence below {gatePct}% — check the answer and its sources, then edit it or click Confirm.
              </div>
            )}
          </>
        ) : (
          <div className="rq-help" style={{ marginTop: 0 }}>No answer yet.</div>
        )}

        {item.citations.length > 0 && editA === null && (
          <details className="rq-sources" open={openSources} onToggle={(e) => setOpenSources((e.target as HTMLDetailsElement).open)}>
            <summary>Sources searched ({item.citations.length})</summary>
            {item.citations.map((c) => (
              <div key={c.n} id={`rq-src-${item.id}-${c.n}`} className={"rq-source" + (flashSrc === c.n ? " flash" : "")}>
                <div className="rq-source-head">
                  [{c.n}] {c.fileName}
                  <Pill color={c.kind === "guidance" ? "gray" : "blue"}>{c.kind === "guidance" ? "Guidance" : c.docType ?? "Device document"}</Pill>
                  <span style={{ fontWeight: 400, color: "var(--ink-400)" }}>match {pct(c.score)}</span>
                </div>
                <div className="rq-source-excerpt">{c.excerpt}</div>
              </div>
            ))}
          </details>
        )}

        {!locked && editA === null && (
          <div className="rq-actions">
            <button className="btn btn-secondary" disabled={disabled} onClick={onGenerate}>
              {busy && item.answer ? <Loader2 className="spin" /> : item.answer ? <RotateCcw /> : <Sparkles />}
              {item.answer ? "Regenerate" : "Generate answer"}
            </button>
            {item.answer && (
              <button className="btn btn-secondary" disabled={disabled} onClick={() => setEditA(item.answer ?? "")}>
                <Pencil /> Edit answer
              </button>
            )}
            {item.answer && !item.reviewed && (
              <button className="btn btn-secondary" disabled={disabled} onClick={() => onEdit({ reviewed: true })}>
                <CheckCircle2 /> Confirm
              </button>
            )}
            {item.answer && item.reviewed && item.answerOrigin === "ai-generated" && (
              <button className="btn btn-ghost" disabled={disabled} onClick={() => onEdit({ reviewed: false })}>
                <Undo2 /> Undo confirm
              </button>
            )}
            {!item.answer && (
              <button className="btn btn-ghost" disabled={disabled} onClick={() => setEditA("")}>
                <Pencil /> Write answer
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
