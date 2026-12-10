import type { CSSProperties } from "react";

/**
 * Grey placeholder shapes shown while data loads — shaped like the content that's coming
 * (table rows, stat cards, cards), so the page feels faster than with a spinner.
 * Styles: .skel* in App.css (shimmer respects prefers-reduced-motion).
 */
export type SkeletonKind = "table" | "stats" | "cards";

export function SkeletonBlock({ w = "100%", h = 12, r, style }: { w?: number | string; h?: number | string; r?: number; style?: CSSProperties }) {
  return <span className="skel" style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden />;
}

/** Table-shaped placeholder: a header row + `rows` body rows of `cols` cells. */
export function SkeletonTable({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  const widths = ["70%", "85%", "55%", "65%", "45%", "60%", "50%", "75%"];
  return (
    <div className="skel-table" role="status" aria-label="Loading">
      <div className="skel-row head" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: cols }, (_, c) => (
          <SkeletonBlock key={c} w="45%" h={10} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="skel-row" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }, (_, c) => (
            <SkeletonBlock key={c} w={widths[(r + c) % widths.length]} h={c === 0 ? 13 : 11} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Stat-card placeholders (same grid as .stat-grid). */
export function SkeletonStats({ count = 5 }: { count?: number }) {
  return (
    <div className="stat-grid" role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="stat-card">
          <SkeletonBlock w="55%" h={10} />
          <SkeletonBlock w="40%" h={28} style={{ margin: "14px 0 10px" }} />
          <SkeletonBlock w="70%" h={10} />
        </div>
      ))}
    </div>
  );
}

/** Card placeholders, e.g. chart cards or a device grid. */
export function SkeletonCards({ count = 4, height = 180, className = "skel-cards" }: { count?: number; height?: number; className?: string }) {
  return (
    <div className={className} role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card" style={{ minHeight: height }}>
          <SkeletonBlock w="50%" h={13} />
          <SkeletonBlock w="100%" h={height - 80} r={10} style={{ marginTop: 18 }} />
        </div>
      ))}
    </div>
  );
}

/** Picks the placeholder for a LoadState `skeleton` kind. */
export default function Skeleton({ kind, rows, cols }: { kind: SkeletonKind; rows?: number; cols?: number }) {
  if (kind === "stats")
    return (
      <>
        <SkeletonStats />
        <SkeletonCards count={4} height={220} className="chart-row" />
      </>
    );
  // Same grid as the Devices page cards.
  if (kind === "cards") return <SkeletonCards count={8} height={190} className="empty-grid" />;
  return (
    <div className="card">
      <SkeletonTable rows={rows} cols={cols} />
    </div>
  );
}
