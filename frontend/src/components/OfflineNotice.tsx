import { useState } from "react";
import { AlertTriangle, Loader2, RotateCw, WifiOff } from "lucide-react";
import { isOfflineError } from "../utils/offline";

/**
 * Centred "couldn't load" message for pages that keep their header, options and composer
 * on screen (New validation, New change request, Regulatory Responses) — shown in the
 * middle of the page instead of a yellow banner.
 */
export default function OfflineNotice({
  error,
  what,
  onRetry,
}: {
  error: string;
  /** What couldn't be loaded, e.g. "the device list". */
  what?: string;
  onRetry?: () => void | Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const offline = isOfflineError(error);

  const retry = async () => {
    if (!onRetry) return;
    setBusy(true);
    try {
      await onRetry();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="alert" className="load-error inline offline-notice">
      <span className={"load-error-icon" + (offline ? " offline" : "")}>
        {offline ? <WifiOff size={20} /> : <AlertTriangle size={20} />}
      </span>
      <div className="load-error-title">{offline ? "Can't reach the server" : `Couldn't load ${what ?? "this page"}`}</div>
      <p className="load-error-text">
        {offline
          ? `${what ? `Couldn't load ${what}. ` : ""}Check that the backend is running, then try again.`
          : error}
      </p>
      {onRetry && (
        <button type="button" className="btn btn-primary" onClick={retry} disabled={busy}>
          {busy ? <Loader2 className="spin" /> : <RotateCw />} {busy ? "Checking…" : "Try again"}
        </button>
      )}
      <style>{"@keyframes spin{to{transform:rotate(360deg)}} .spin{animation:spin 1s linear infinite}"}</style>
    </div>
  );
}
