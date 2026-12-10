import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import PageLoader from "./PageLoader";
import { api, type AnalysisStatus } from "../api/client";
import { useApi } from "../api/useApi";
import type { ChangeRequestDetail } from "../data/types";
import LoadState from "./LoadState";
import { LiveAnalysis } from "./LiveAnalysis";

const POLL_MS = 3000;

/**
 * Loads a change request's latest AI report and renders `children(detail)`.
 *
 * The AI assessment runs in the background after submission. Until the first
 * report exists the API answers 409; this component then shows progress,
 * polls the status and loads the report as soon as it's ready — or shows the
 * error with a "Retry analysis" button if it failed.
 */
export function WithChangeRequest({
  id,
  children,
}: {
  id: string;
  children: (detail: ChangeRequestDetail) => ReactNode;
}) {
  const { data, loading, error, errorStatus, reload } = useApi(() => api.getChangeRequest(id), [id]);

  if (!data && !loading && errorStatus === 409) {
    return <AnalysisPending id={id} onReady={reload} />;
  }
  // `loading` is also true while switching to another change — show the loader, not the previous one.
  if (loading || !data) return <LoadState loading={loading} error={error} onRetry={reload} />;

  return (
    <Fragment key={id}>
      <ReanalysisBanner id={id} detail={data} onReady={reload} />
      {children(data)}
    </Fragment>
  );
}

/** Polls /status while `active`; calls onDone when the analysis is no longer running. */
function useAnalysisPolling(id: string, active: boolean, onDone: (s: AnalysisStatus) => void) {
  const [pollError, setPollError] = useState<string | null>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const s = await api.getChangeStatus(id);
        if (cancelled) return;
        setPollError(null);
        if (!s.analysing) {
          onDoneRef.current(s);
          return;
        }
      } catch (e) {
        if (cancelled) return;
        setPollError(e instanceof Error ? e.message : "Couldn't check the analysis status.");
      }
      timer = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, active]);

  return { pollError };
}

/** No report yet: first analysis running, or it failed. */
function AnalysisPending({ id, onReady }: { id: string; onReady: () => void }) {
  // "live" = Server-Sent Events (steps + streamed draft); "poll" = fallback status polling.
  const [mode, setMode] = useState<"live" | "poll">("live");
  const [polling, setPolling] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const { pollError } = useAnalysisPolling(id, polling && mode === "poll", (s) => {
    setPolling(false);
    if (s.hasReport) onReady();
    else setFailed(s.error ?? "The AI assessment failed.");
  });

  const retry = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      await api.reanalyseChange(id, "Retry after failed analysis");
      setFailed(null);
      setPolling(true);
      setMode("live");
    } catch (e) {
      setRetryError(e instanceof Error ? e.message : "Couldn't restart the analysis.");
    } finally {
      setRetrying(false);
    }
  };

  if (failed) {
    return (
      <div className="card" style={{ maxWidth: 720, margin: "40px auto" }}>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
          <AlertTriangle size={20} style={{ color: "var(--red-600, #dc2626)", flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            <div className="card-title" style={{ marginBottom: 6 }}>The AI assessment for {id} failed</div>
            <p style={{ fontSize: 13, color: "var(--ink-500)", margin: "0 0 12px", wordBreak: "break-word" }}>{failed}</p>
            <p style={{ fontSize: 13, color: "var(--ink-500)", margin: "0 0 14px" }}>
              The change and its documents are saved — nothing needs to be re-entered.
            </p>
            {retryError && <p style={{ fontSize: 13, color: "var(--red-600, #dc2626)", margin: "0 0 10px" }}>{retryError}</p>}
            <button className="btn btn-primary" onClick={retry} disabled={retrying}>
              <RefreshCw /> {retrying ? "Restarting…" : "Retry analysis"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === "live" && polling) {
    return (
      <LiveAnalysis
        id={id}
        onDone={() => {
          setPolling(false);
          onReady();
        }}
        onFailed={(error) => {
          setPolling(false);
          setFailed(error);
        }}
        onUnavailable={() => setMode("poll")}
      />
    );
  }

  return (
    <PageLoader label={<>Analysing {id} — pulling the product dossier, regulations and guidance…</>}>
      <div style={{ fontSize: 12.5 }}>This usually takes about a minute. You can leave this page; the analysis keeps running.</div>
      {pollError && <div style={{ fontSize: 12.5, color: "var(--red-600, #dc2626)", marginTop: 6 }}>{pollError} Retrying…</div>}
    </PageLoader>
  );
}

/** A report exists: show a note while a re-analysis runs, or if the last one failed. */
function ReanalysisBanner({ id, detail, onReady }: { id: string; detail: ChangeRequestDetail; onReady: () => void }) {
  const running = detail.status === "Analysing";
  useAnalysisPolling(id, running, () => onReady());

  if (running) {
    return (
      <div className="alert-box" style={{ marginBottom: 12 }}>
        <Loader2 style={{ animation: "spin 1s linear infinite" }} />
        <span>Re-analysing this change — showing the previous assessment until the new one is ready.</span>
        <style>{"@keyframes spin{to{transform:rotate(360deg)}}"}</style>
      </div>
    );
  }
  if (detail.analysisError) {
    return (
      <div className="alert-box" style={{ marginBottom: 12 }}>
        <AlertTriangle />
        <span>The latest re-analysis failed ({detail.analysisError}). Showing the previous assessment.</span>
      </div>
    );
  }
  return null;
}
