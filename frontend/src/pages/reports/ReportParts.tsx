import type { ReactNode } from "react";
import DonutChart from "../../components/DonutChart";
import CountUp, { Trend } from "../../components/CountUp";

export function Kpi({ label, value, sub, tone }: { label: string; value: number | string; sub?: ReactNode; tone?: "red" | "green" | "amber" }) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>
      <div className={"stat-value" + (tone ? ` ${tone}` : "")}>
        <CountUp value={value} />
      </div>
      {sub !== undefined && <Trend text={sub} />}
    </div>
  );
}

/** Donut + legend, same layout as the dashboard cards. */
export function DonutCard({ title, data }: { title: string; data: { label: string; value: number; color: string }[] }) {
  const total = data.reduce((n, x) => n + x.value, 0);
  return (
    <div className="card" style={{ marginBottom: 0 }}>
      <div className="card-title" style={{ marginBottom: 14 }}>{title}</div>
      {total === 0 ? (
        <p style={{ fontSize: 13, color: "var(--ink-500)" }}>No data yet.</p>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <DonutChart data={data.filter((x) => x.value > 0)} />
          </div>
          <div className="legend">
            {data.map((x) => (
              <div className="legend-item" key={x.label}>
                <span className="legend-swatch" style={{ background: x.color }} />
                {x.label} · <strong>{x.value}</strong>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Horizontal stacked bars, one row per group (e.g. geography), segments per status. */
export function StackedBars({
  title,
  rows,
  keys,
  colors,
}: {
  title: string;
  rows: { label: string }[];
  keys: string[];
  colors: Record<string, string>;
}) {
  const val = (r: { label: string }, k: string) => Number((r as unknown as Record<string, unknown>)[k] ?? 0);
  const max = Math.max(1, ...rows.map((r) => keys.reduce((n, k) => n + val(r, k), 0)));
  return (
    <div className="card" style={{ marginBottom: 0 }}>
      <div className="card-title" style={{ marginBottom: 14 }}>{title}</div>
      {rows.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--ink-500)" }}>No data yet.</p>
      ) : (
        <>
          {rows.map((r) => {
            const total = keys.reduce((n, k) => n + val(r, k), 0);
            return (
              <div className="ct-stack-row" key={r.label}>
                <span title={r.label} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
                <div className="ct-stack-track" style={{ width: `${(total / max) * 100}%` }}>
                  {keys.map((k) =>
                    val(r, k) > 0 ? (
                      <span key={k} title={`${k}: ${val(r, k)}`} style={{ width: `${(val(r, k) / total) * 100}%`, background: colors[k] }} />
                    ) : null,
                  )}
                </div>
                <strong style={{ color: "var(--ink-900)" }}>{total}</strong>
              </div>
            );
          })}
          <div className="legend-row">
            {keys.map((k) => (
              <span className="legend-item" key={k}>
                <span className="legend-swatch" style={{ background: colors[k] }} />
                {k}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
