import { EventEmitter } from "node:events";

export type StepStatus = "running" | "done" | "failed" | "skipped";

export interface ProgressStep {
  key: string;
  label: string;
  status: StepStatus;
  detail?: string;
}

export type AnalysisEvent =
  | { type: "step"; step: ProgressStep }
  | { type: "delta"; text: string }
  | { type: "reset"; reason: string }
  | { type: "done" }
  | { type: "failed"; error: string };

export interface AnalysisSnapshot {
  steps: ProgressStep[];
  draft: string;
  finished: null | "done" | "failed";
  error?: string;
}

interface Run {
  snapshot: AnalysisSnapshot;
  emitter: EventEmitter;
  pendingDelta: string;
  flushTimer: NodeJS.Timeout | null;
}

const runs = new Map<string, Run>();
const KEEP_FINISHED_MS = 2 * 60_000;
const DELTA_FLUSH_MS = 150; // batch tokens so the browser gets ~7 updates/s, not hundreds

function getRun(changeId: string): Run {
  let run = runs.get(changeId);
  if (!run) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(50);
    run = {
      snapshot: { steps: [], draft: "", finished: null },
      emitter,
      pendingDelta: "",
      flushTimer: null,
    };
    runs.set(changeId, run);
  }
  return run;
}

function flush(run: Run): void {
  if (run.flushTimer) {
    clearTimeout(run.flushTimer);
    run.flushTimer = null;
  }
  if (!run.pendingDelta) return;
  const text = run.pendingDelta;
  run.pendingDelta = "";
  run.emitter.emit("event", { type: "delta", text } satisfies AnalysisEvent);
}

/** Progress reporter for one analysis run. */
export function analysisProgress(changeId: string) {
  // A new run replaces whatever an earlier run of this change left behind,
  // keeping the emitter so viewers already waiting for it stay subscribed.
  const run = getRun(changeId);
  run.snapshot = { steps: [], draft: "", finished: null };

  const setStep = (
    key: string,
    label: string,
    status: StepStatus,
    detail?: string,
  ) => {
    const step: ProgressStep = {
      key,
      label,
      status,
      ...(detail ? { detail } : {}),
    };
    const i = run.snapshot.steps.findIndex((s) => s.key === key);
    if (i >= 0) run.snapshot.steps[i] = step;
    else run.snapshot.steps.push(step);
    flush(run);
    run.emitter.emit("event", { type: "step", step } satisfies AnalysisEvent);
  };

  return {
    step: setStep,
    /** Runs `fn` as a step: "running" → "done" (with its detail) or "failed". */
    async track<T>(
      key: string,
      label: string,
      fn: () => Promise<T>,
      detail?: (r: T) => string | undefined,
    ): Promise<T> {
      setStep(key, label, "running");
      try {
        const r = await fn();
        setStep(key, label, "done", detail?.(r));
        return r;
      } catch (err) {
        setStep(
          key,
          label,
          "failed",
          err instanceof Error ? err.message : String(err),
        );
        throw err;
      }
    },
    delta(text: string) {
      run.snapshot.draft += text;
      run.pendingDelta += text;
      if (!run.flushTimer)
        run.flushTimer = setTimeout(() => flush(run), DELTA_FLUSH_MS);
    },
    reset(reason: string) {
      flush(run);
      run.snapshot.draft = "";
      run.emitter.emit("event", {
        type: "reset",
        reason,
      } satisfies AnalysisEvent);
    },
    finish(result: { ok: true } | { ok: false; error: string }) {
      flush(run);
      run.snapshot.finished = result.ok ? "done" : "failed";
      if (!result.ok) run.snapshot.error = result.error;
      run.emitter.emit(
        "event",
        (result.ok
          ? { type: "done" }
          : { type: "failed", error: result.error }) satisfies AnalysisEvent,
      );
      const finishedSnapshot = run.snapshot;
      setTimeout(() => {
        // Only drop it if no newer run has started since.
        if (runs.get(changeId)?.snapshot === finishedSnapshot)
          runs.delete(changeId);
      }, KEEP_FINISHED_MS).unref();
    },
  };
}

export type AnalysisProgress = ReturnType<typeof analysisProgress>;

/** No-op reporter (e.g. for scripts / tests that call the pipeline directly). */
export const silentProgress: AnalysisProgress = {
  step: () => {},
  track: (_k, _l, fn) => fn(),
  delta: () => {},
  reset: () => {},
  finish: () => {},
};

export function subscribeToAnalysis(
  changeId: string,
  onEvent: (e: AnalysisEvent) => void,
  opts: { waitForStart?: boolean } = {},
): { snapshot: AnalysisSnapshot | null; unsubscribe: () => void } {
  const run = opts.waitForStart ? getRun(changeId) : runs.get(changeId);
  if (!run) return { snapshot: null, unsubscribe: () => {} };
  if (opts.waitForStart && run.snapshot.finished)
    run.snapshot = { steps: [], draft: "", finished: null };
  flush(run);
  const snapshot = structuredClone(run.snapshot);
  run.emitter.on("event", onEvent);
  return { snapshot, unsubscribe: () => run.emitter.off("event", onEvent) };
}
