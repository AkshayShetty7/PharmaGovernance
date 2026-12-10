import { useEffect, type ReactNode } from "react";
import { AlertTriangle, Loader2, RotateCw, WifiOff, type LucideIcon } from "lucide-react";
import { isOfflineError, reportOffline } from "../utils/offline";
import PageLoader from "./PageLoader";
import Skeleton, { SkeletonTable, type SkeletonKind } from "./Skeleton";
import EmptyState, { type EmptyAction } from "./EmptyState";

export default function LoadState({
  loading,
  error,
  empty,
  emptyHint,
  emptyIcon,
  emptyAction,
  onRetry,
  inline,
  skeleton,
  skeletonRows,
  skeletonCols,
  children,
}: {
  loading?: boolean;
  error?: string | null;
  /** Title of the empty state; set it only when there is nothing to show. */
  empty?: ReactNode;
  emptyHint?: ReactNode;
  emptyIcon?: LucideIcon;
  /** Main button on the empty state, e.g. "New validation". */
  emptyAction?: EmptyAction;
  onRetry?: () => void;
  /** @deprecated no longer changes anything; kept so existing callers compile. */
  compact?: boolean;
  /** Loader centred inside its own box (e.g. inside a card) instead of the page. */
  inline?: boolean;
  /** Show grey placeholders shaped like the content instead of a spinner. */
  skeleton?: SkeletonKind;
  skeletonRows?: number;
  skeletonCols?: number;
  children?: ReactNode;
}) {
  const offline = !loading && isOfflineError(error);
  // Backend unreachable: Layout swaps the whole page for one centred offline screen.
  useEffect(() => {
    if (offline) reportOffline();
  }, [offline]);

  if (loading && skeleton) {
    // Inside a card the table placeholder goes straight in; on the page it gets its own card.
    if (inline && skeleton === "table") return <SkeletonTable rows={skeletonRows} cols={skeletonCols} />;
    return <Skeleton kind={skeleton} rows={skeletonRows} cols={skeletonCols} />;
  }
  // Page-level loader: centred in the visible content area on every page.
  if (loading && !inline) return <PageLoader />;
  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          minHeight: inline ? 160 : "calc(100vh - 260px)",
          color: "var(--ink-500)",
          fontSize: 14,
        }}
      >
        <Loader2
          size={inline ? 24 : 32}
          style={{
            animation: "spin 1s linear infinite",
            color: "var(--blue-600, #2563eb)",
          }}
        />
        Loading…
        <style>{"@keyframes spin{to{transform:rotate(360deg)}}"}</style>
      </div>
    );
  }
  if (error) {
    return (
      <div
        role="alert"
        className={"load-error" + (inline ? " inline" : "")}
      >
        <span className={"load-error-icon" + (offline ? " offline" : "")}>
          {offline ? <WifiOff size={inline ? 20 : 26} /> : <AlertTriangle size={inline ? 20 : 26} />}
        </span>
        <div className="load-error-title">
          {offline ? "Can't reach the server" : "Something went wrong"}
        </div>
        <p className="load-error-text">
          {offline
            ? "The app couldn't connect to the backend. Check that it's running and that you're online, then try again."
            : error}
        </p>
        {onRetry && (
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            <RotateCw /> Try again
          </button>
        )}
      </div>
    );
  }
  if (empty) {
    return <EmptyState title={empty} hint={emptyHint} icon={emptyIcon} action={emptyAction} inline={inline} />;
  }
  return <>{children}</>;
}
