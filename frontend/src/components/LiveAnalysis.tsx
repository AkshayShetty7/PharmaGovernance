import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Circle, Loader2, MinusCircle, Sparkles, XCircle } from "lucide-react";
import { api } from "../api/client";
import { parsePartialJson } from "../utils/partialJson";
import { RiskPill } from "./Pill";
import { RegulatoryDecisions, RiskImpactSection } from "./GovernanceSections";
import type { RegulatoryDecision, RiskImpact, YesNoUnclear } from "../data/types";

/**
 * Live view of a running analysis (Server-Sent Events):
 *   A) the data-gathering steps as they happen, and
 *   B) the AI's answer streamed in as it is written — clearly marked as an
 *      unchecked draft. When the backend has validated and saved the report,
 *      `onDone` fires and the caller loads the real (checked) report.
 *
 * If the live stream can't be used (old backend, proxy blocks it, server
 * restarted), `onUnavailable` fires so the caller can fall back to polling.
 */

interface Step {
  key: string;
  label: string;
  status: "running" | "done" | "failed" | "skipped";
  detail?: string;
}

interface Snapshot {
  steps: Step[];
  draft: string;
  finished: null | "done" | "failed";
  error?: string;
}

export function LiveAnalysis({
  id,
  onDone,
  onFailed,
  onUnavailable,
}: {
  id: string;
  onDone: () => void;
  onFailed: (error: string) => void;
  onUnavailable: () => void;
}) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [draft, setDraft] = useState("");
  const [rewriting, setRewriting] = useState<string | null>(null);
  const cb = useRef({ onDone, onFailed, onUnavailable });
  cb.current = { onDone, onFailed, onUnavailable };

  useEffect(() => {
    let es: EventSource;
    try {
      es = new EventSource(api.changeEventsUrl(id), { withCredentials: true });
    } catch {
      cb.current.onUnavailable();
      return;
    }
    let gotData = false;
    let finished = false;
    let errors = 0;
    const end = (fn: () => void) => {
      finished = true;
      es.close();
      fn();
    };
    const data = (e: Event) => JSON.parse((e as MessageEvent).data);

    es.addEventListener("snapshot", (e) => {
      gotData = true;
      errors = 0;
      const s = data(e) as Snapshot;
      setSteps(s.steps);
      setDraft(s.draft);
      if (s.finished === "done") end(() => cb.current.onDone());
      else if (s.finished === "failed") end(() => cb.current.onFailed(s.error ?? "The AI assessment failed."));
    });
    es.addEventListener("step", (e) => {
      const { step } = data(e) as { step: Step };
      setSteps((prev) => {
        const i = prev.findIndex((p) => p.key === step.key);
        if (i < 0) return [...prev, step];
        const next = [...prev];
        next[i] = step;
        return next;
      });
    });
    es.addEventListener("delta", (e) => {
      const { text } = data(e) as { text: string };
      setDraft((d) => d + text);
    });
    es.addEventListener("reset", (e) => {
      setDraft("");
      setRewriting((data(e) as { reason: string }).reason);
    });
    es.addEventListener("done", () => end(() => cb.current.onDone()));
    es.addEventListener("failed", (e) => end(() => cb.current.onFailed((data(e) as { error: string }).error)));
    // Nothing running on the server (e.g. it just finished): let the caller check the status.
    es.addEventListener("idle", () => end(() => cb.current.onUnavailable()));
    es.onerror = () => {
      if (finished) return;
      errors += 1;
      // EventSource reconnects by itself; give up after repeated failures or if it never connected.
      if (!gotData || errors >= 3) end(() => cb.current.onUnavailable());
    };
    return () => {
      finished = true;
      es.close();
    };
  }, [id]);

  const aiStarted = steps.some((s) => s.key === "ai");

  return (
    <div style={{ maxWidth: 860, width: "100%", margin: "0 auto", paddingBottom: 60 }}>
      <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
        <span className="chat-avatar">
          <Sparkles size={15} />
        </span>
        <div style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.7, color: "var(--ink-700)" }}>
          <div style={{ fontWeight: 700, color: "var(--ink-900)", marginBottom: 6 }}>Analysing {id}</div>
          <StepList steps={steps} />
          {rewriting && (
            <div className="alert-box" style={{ marginTop: 10 }}>
              The first AI answer failed the automatic check and is being rewritten.
            </div>
          )}
          {aiStarted && <DraftReport draft={draft} />}
          {!aiStarted && (
            <div style={{ fontSize: 12.5, color: "var(--ink-400)", marginTop: 10 }}>
              You can leave this page — the analysis keeps running in the background.
            </div>
          )}
        </div>
      </div>
      <style>{"@keyframes spin{to{transform:rotate(360deg)}} @keyframes blink{50%{opacity:0}}"}</style>
    </div>
  );
}

function StepList({ steps }: { steps: Step[] }) {
  if (!steps.length) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--ink-500)", fontSize: 13 }}>
        <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> Waiting to start…
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
      {steps.map((s) => (
        <div key={s.key} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <span style={{ marginTop: 3, flexShrink: 0 }}>
            {s.status === "running" && <Loader2 size={14} style={{ animation: "spin 1s linear infinite", color: "var(--brand, #2563eb)" }} />}
            {s.status === "done" && <CheckCircle2 size={14} style={{ color: "var(--green-600, #16a34a)" }} />}
            {s.status === "failed" && <XCircle size={14} style={{ color: "var(--amber-600, #d97706)" }} />}
            {s.status === "skipped" && <MinusCircle size={14} style={{ color: "var(--ink-400)" }} />}
          </span>
          <span style={{ color: s.status === "running" ? "var(--ink-900)" : "var(--ink-700)" }}>
            {s.label}
            {s.detail && <span style={{ color: "var(--ink-400)" }}> — {s.detail}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---- Draft rendering ------------------------------------------------------

type Draft = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : undefined);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const strings = (v: unknown) => arr(v).filter((x): x is string => typeof x === "string" && x.trim() !== "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Draft) : undefined);
const yn = (v: unknown): YesNoUnclear => (v === "Yes" || v === "No" ? v : "Unclear");
const LEVELS = ["High", "Medium", "Low"];

/** Turns a half-written object into the shapes the shared sections expect. */
function toDecisions(v: unknown): RegulatoryDecision[] {
  return arr(v)
    .map(obj)
    .filter((d): d is Draft => !!d && !!str(d.authority))
    .map((d) => ({
      authority: str(d.authority),
      region: str(d.region),
      decision: str(d.decision) as RegulatoryDecision["decision"],
      pathway: str(d.pathway),
      rationale: str(d.rationale),
      decisionPath: arr(d.decisionPath)
        .map(obj)
        .filter((q): q is Draft => !!q && !!str(q.question))
        .map((q) => ({ question: str(q.question), answer: yn(q.answer), note: str(q.note) })),
    }));
}

function toRisk(v: unknown): RiskImpact | undefined {
  const r = obj(v);
  if (!r) return undefined;
  return {
    summary: str(r.summary),
    hazards: arr(r.hazards)
      .map(obj)
      .filter((h): h is Draft => !!h && !!str(h.id))
      .map((h) => ({
        id: str(h.id),
        description: str(h.description),
        currentRisk: str(h.currentRisk),
        postChangeRisk: str(h.postChangeRisk),
        riskControlAffected: yn(h.riskControlAffected),
        notes: str(h.notes),
      })),
    newHazards: strings(r.newHazards),
    riskFileUpdateRequired: yn(r.riskFileUpdateRequired),
  };
}

function DraftReport({ draft }: { draft: string }) {
  const d = useMemo(() => (obj(parsePartialJson(draft)) ?? {}) as Draft, [draft]);
  const level = str(d.impactLevel);
  const score = num(d.impactScore);
  const authorities = arr(d.authorities).map(obj).filter((a): a is Draft => !!a && !!str(a.authority));
  const lists: [string, string[]][] = [
    ["Required activities", strings(d.requiredActivities)],
    ["Missing documents", strings(d.missingDocuments)],
    ["Compliance risks", strings(d.complianceRisks)],
    ["Recommended actions", [...strings(d.immediateActions), ...strings(d.regulatoryActions)]],
  ];

  return (
    <div style={{ marginTop: 16 }}>
      <div
        style={{
          display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600,
          color: "var(--amber-600, #d97706)", border: "1px dashed currentColor", borderRadius: 999, padding: "2px 10px",
        }}
      >
        <Circle size={8} fill="currentColor" style={{ animation: "blink 1s step-start infinite" }} />
        Draft — the AI is still writing. It will be checked before it's saved.
      </div>

      {(level || score !== undefined) && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "12px 0 6px" }}>
          <span style={{ fontWeight: 700, color: "var(--ink-900)" }}>Regulatory impact:</span>
          {LEVELS.includes(level) && <RiskPill level={level} />}
          <span style={{ fontSize: 12.5, color: "var(--ink-500)" }}>
            {score !== undefined && `score ${score}/100`}
          </span>
        </div>
      )}

      {str(d.analysisSummary) && (
        <p style={{ margin: 0 }}>
          {str(d.analysisSummary)}
          <span style={{ animation: "blink 1s step-start infinite" }}>▍</span>
        </p>
      )}

      <RegulatoryDecisions items={toDecisions(d.regulatoryDecisions)} />

      {authorities.length > 0 && (
        <DraftSection title="By health authority">
          {authorities.map((a, i) => (
            <div key={i} className="chat-card">
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <strong style={{ color: "var(--ink-900)" }}>{str(a.authority)}</strong>
                <span style={{ color: "var(--ink-400)", fontSize: 12.5 }}>{str(a.region)}</span>
                {LEVELS.includes(str(a.impact)) && <RiskPill level={str(a.impact)} />}
              </div>
              <div>{str(a.action)}</div>
            </div>
          ))}
        </DraftSection>
      )}

      <RiskImpactSection risk={toRisk(d.riskImpact)} />

      {str(d.aiInsight) && (
        <DraftSection title="Key insight">
          <div className="chat-insight">{str(d.aiInsight)}</div>
        </DraftSection>
      )}

      {lists.map(([title, items]) =>
        items.length ? (
          <DraftSection key={title} title={title}>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {items.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          </DraftSection>
        ) : null
      )}

      {!draft && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--ink-500)", fontSize: 13, marginTop: 10 }}>
          <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> Waiting for the AI's first words…
        </div>
      )}
    </div>
  );
}

function DraftSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-900)", marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}
