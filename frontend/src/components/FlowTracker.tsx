import { useEffect, useState } from "react";
import { Check, Clock, Loader2, X } from "lucide-react";
import { api, type FlowStep, type SkuScopeSummary } from "../api/client";
import { peek, remember } from "../api/cache";

/**
 * End-to-end progress of a change (PLM notice → AI assessment → country impact →
 * action plan → documents → closed), shown inside the existing tabs instead of a
 * second bar: a status icon on the tabs that have one, plus one summary line.
 */

export type TabStatus = { status: "done" | "active" | "waiting" | "failed"; detail: string };

/** Loads the journey (and the SKU scope); refreshes when `refreshKey` changes (e.g. switching tabs). */
export function useChangeFlow(id: string, refreshKey?: string): { steps: FlowStep[] | null; scope: SkuScopeSummary | null } {
  type Flow = { steps: FlowStep[] | null; scope: SkuScopeSummary | null };
  const ck = `flow:${id}`;
  const [flow, setFlow] = useState<Flow>(() => peek<Flow>(ck) ?? { steps: null, scope: null });
  useEffect(() => {
    let cancelled = false;
    const hit = peek<Flow>(ck);
    if (hit) setFlow(hit);
    api
      .getChangeFlow(id)
      .then((r) => !cancelled && setFlow(remember(ck, { steps: r.steps, scope: r.scope ?? null })))
      .catch(() => !cancelled && setFlow({ steps: null, scope: null })); // progress is extra info — never block the page
    return () => {
      cancelled = true;
    };
  }, [id, refreshKey]);
  return flow;
}

const shown = (s: FlowStep | undefined): TabStatus | null =>
  s && (s.status === "done" || s.status === "active" || s.status === "waiting" || s.status === "failed")
    ? { status: s.status, detail: s.detail }
    : null;

/** Which tab shows which step. Country Plan combines country impact + action plan. */
export function tabStatuses(steps: FlowStep[] | null): Record<string, TabStatus> {
  if (!steps) return {};
  const by = (k: string) => steps.find((s) => s.key === k);
  const out: Record<string, TabStatus> = {};

  const ai = shown(by("assessment"));
  if (ai) out["ai-impact"] = ai;

  const countries = by("countries");
  const actions = by("actions");
  if (countries && actions && countries.status !== "pending") {
    const waiting = countries.status === "waiting" || actions.status === "waiting";
    const done = countries.status === "done" && (actions.status === "done" || actions.status === "pending");
    if (waiting || done) {
      out.countries = {
        status: waiting ? "waiting" : "done",
        detail: `Countries: ${countries.detail} — Actions: ${actions.detail}`,
      };
    }
  }
  return out;
}

const ICON = { done: Check, active: Loader2, waiting: Clock, failed: X } as const;

/** Small status icon inside a tab. Only "active" (AI running) spins. */
export function TabStatusIcon({ status }: { status: TabStatus }) {
  const Icon = ICON[status.status];
  return (
    <span className={`tab-status ${status.status}`} aria-hidden="true">
      <Icon size={11} className={status.status === "active" ? "spin" : undefined} />
    </span>
  );
}

/** One line above the tabs: where the change came from and what it is waiting for. */
export function FlowSummary({ steps, scope }: { steps: FlowStep[] | null; scope?: SkuScopeSummary | null }) {
  if (!steps) return null;
  const by = (k: string) => steps.find((s) => s.key === k);
  const plm = by("plm");
  const ai = by("assessment");
  const ready = by("ready");

  const origin = plm?.status === "done" ? `From PLM notice ${plm.detail}` : "Entered manually";
  // The "Waiting for RA: …" summary was removed at the user's request; only AI running / failed / complete show.
  let state: { text: string; kind: TabStatus["status"] | "pending" } | null = null;
  if (ai?.status === "active") state = { text: "AI assessment running…", kind: "active" };
  else if (ai?.status === "failed") state = { text: `AI assessment failed — ${ai.detail}`, kind: "failed" };
  else if (ready?.status === "done") state = { text: `Complete — ${ready.detail}`, kind: "done" };

  return (
    <div className={`flow-summary ${state?.kind ?? "pending"}`}>
      <span className="flow-summary-origin">{origin}</span>
      {scope && (
        <>
          <span className="flow-summary-sep">·</span>
          <span className="flow-summary-scope">
            {scope.matchSource === "part-match" && scope.matchedParts.length ? `${scope.matchedParts.join(", ")} → ` : ""}
            {scope.skusAffected} of {scope.skusTotal} SKUs → {scope.countries} countries → {scope.registrations} registrations
          </span>
        </>
      )}
      {state && (
        <>
          <span className="flow-summary-sep">·</span>
          <span className="flow-summary-state">{state.text}</span>
        </>
      )}
    </div>
  );
}
