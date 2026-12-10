import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";

type Box = { top: number; left: number; width: number; height: number };

/** Visible area of the main content column (right of the sidebar), or the whole window as a fallback. */
function contentBox(): Box {
  const el = document.querySelector(".main-col");
  if (!el) return { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
  const r = el.getBoundingClientRect();
  return {
    top: Math.max(0, r.top),
    left: Math.max(0, r.left),
    width: Math.min(r.right, window.innerWidth) - Math.max(0, r.left),
    height: Math.min(r.bottom, window.innerHeight) - Math.max(0, r.top),
  };
}

/**
 * Page-level loader, always centred in the visible content area (beside the sidebar),
 * whatever headers or cards sit above it on the page. A transparent placeholder keeps the
 * page's layout height while loading. Clicks pass through, so header controls stay usable.
 */
export default function PageLoader({ label = "Loading…", children }: { label?: ReactNode; children?: ReactNode }) {
  const [box, setBox] = useState<Box | null>(null);

  useLayoutEffect(() => {
    const update = () => setBox(contentBox());
    update();
    window.addEventListener("resize", update);
    // The sidebar can collapse / expand while loading.
    const el = document.querySelector(".main-col");
    const ro = el && typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (el && ro) ro.observe(el);
    return () => {
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, []);

  return (
    <div style={{ minHeight: "calc(100vh - 260px)" }}>
      {box &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            style={{
              position: "fixed",
              ...box,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              color: "var(--ink-500)",
              fontSize: 14,
              textAlign: "center",
              pointerEvents: "none",
              zIndex: 5,
            }}
          >
            <Loader2 size={32} style={{ animation: "page-loader-spin 1s linear infinite", color: "var(--blue-600, #2563eb)" }} />
            <div style={{ maxWidth: 520, padding: "0 16px" }}>{label}</div>
            {children && <div style={{ maxWidth: 520, padding: "0 16px", pointerEvents: "auto" }}>{children}</div>}
            <style>{"@keyframes page-loader-spin{to{transform:rotate(360deg)}}"}</style>
          </div>,
          document.body,
        )}
    </div>
  );
}
