/**
 * Report charts (hand-drawn SVG / HTML, no chart library — same approach as DonutChart).
 *
 *  - RenewalPipeline     certificates expiring per month, stacked by geography
 *  - ExpiryTimeline      every certificate on a time axis, one lane per geography
 *  - CoverageHeatmap     product × geography grid coloured by certificate status
 *  - DocumentReviewChart document review status per product
 *  - TopGapsChart        most common gaps across the latest Compliance Validation runs
 *  - ComplianceTrend     validation runs per month + share of requirements met
 *
 * The certification charts take the already-filtered rows, so the page filters apply.
 */
import type { ReactNode } from "react";
import type {
  CertificationRow,
  DocumentReviewRow,
  DocumentReviewStatus,
  Thresholds,
  TopGap,
  TrendMonth,
} from "../../api/certifications";
import { formatDate } from "../../utils/formatDate";
import { StackedBars } from "./ReportParts";
import { CERT_STATUS_HEX, OVERALL_HEX, PALETTE } from "./reportColors";

// ---------- Shared ----------

/** Display order of geographies (same codes as the backend's utils/countries.ts). */
const GEO_ORDER = ["US", "EU", "UK", "CH", "CA", "AU", "JP", "BR", "CN", "IN", "GLOBAL"];
const geoRank = (code: string) => {
  const i = GEO_ORDER.indexOf(code);
  return i === -1 ? GEO_ORDER.length : i;
};
const sortGeos = (codes: string[]) => [...new Set(codes)].sort((a, b) => geoRank(a) - geoRank(b) || a.localeCompare(b));
export const geoColor = (code: string) => PALETTE[geoRank(code) % PALETTE.length] ?? "var(--chart-slate)";

const CERT_URGENCY = ["Expired", "Expiring Soon", "Recertification Due", "Renewal Due", "Suspended", "Active", "Withdrawn"];

const AXIS = { fill: "var(--ink-500)", fontSize: 11 } as const;
const GRID = "var(--border)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;
const todayIso = () => new Date().toISOString().slice(0, 10);
const dayMs = 86_400_000;

function ChartCard({ title, sub, children, full }: { title: string; sub?: ReactNode; children: ReactNode; full?: boolean }) {
  return (
    <div className="card ct-chart" style={{ marginBottom: 0, gridColumn: full ? "1 / -1" : undefined }}>
      <div className="card-header" style={{ marginBottom: 10 }}>
        <div className="card-title">{title}</div>
        {sub && <span className="muted-note">{sub}</span>}
      </div>
      {children}
    </div>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="legend-row">
      {items.map(([label, color]) => (
        <span className="legend-item" key={label}>
          <span className="legend-swatch" style={{ background: color }} />
          {label}
        </span>
      ))}
    </div>
  );
}

const Empty = ({ text = "No data for the current filters." }: { text?: string }) => (
  <p style={{ fontSize: 13, color: "var(--ink-500)" }}>{text}</p>
);

// ---------- 3. Renewal pipeline ----------

export function RenewalPipeline({ rows, months = 18 }: { rows: CertificationRow[]; months?: number }) {
  const now = new Date();
  const keys = Array.from({ length: months }, (_, i) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)).toISOString().slice(0, 7),
  );
  const buckets = ["Expired", ...keys];
  const data = new Map<string, Map<string, number>>(buckets.map((b) => [b, new Map()]));
  let later = 0;
  const geos: string[] = [];
  for (const r of rows) {
    if (!r.expiresOn || r.status === "Withdrawn") continue;
    const key = r.status === "Expired" ? "Expired" : r.expiresOn.slice(0, 7);
    const b = data.get(key);
    if (!b) {
      if (key > keys[keys.length - 1]) later++;
      continue;
    }
    b.set(r.countryCode, (b.get(r.countryCode) ?? 0) + 1);
    geos.push(r.countryCode);
  }
  const geoList = sortGeos(geos);
  const totals = buckets.map((b) => [...data.get(b)!.values()].reduce((n, v) => n + v, 0));
  const max = Math.max(1, ...totals);
  const W = 760, H = 230, L = 28, R = 8, T = 16, B = 40;
  const pw = W - L - R, ph = H - T - B;
  const step = pw / buckets.length, bw = step * 0.68;
  const y = (v: number) => T + ph - (v / max) * ph;
  const ticks = [0, Math.ceil(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);

  return (
    <ChartCard
      title="Renewal pipeline"
      sub={`Certificates expiring per month · next ${months} months${later ? ` · ${later} later` : ""}`}
    >
      {totals.every((t) => t === 0) ? (
        <Empty />
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Certificates expiring per month">
            {ticks.map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={GRID} />
                <text x={L - 6} y={y(v) + 4} textAnchor="end" style={AXIS}>{v}</text>
              </g>
            ))}
            {buckets.map((b, i) => {
              const x = L + i * step + (step - bw) / 2;
              let acc = 0;
              const isExpired = b === "Expired";
              return (
                <g key={b}>
                  {geoList.map((g) => {
                    const v = data.get(b)!.get(g) ?? 0;
                    if (!v) return null;
                    const y0 = y(acc + v), h = y(acc) - y(acc + v);
                    acc += v;
                    return (
                      <rect key={g} x={x} y={y0} width={bw} height={h} fill={geoColor(g)} rx={2}>
                        <title>{`${isExpired ? "Expired" : `${monthLabel(b)} ${b.slice(0, 4)}`} · ${g}: ${v}`}</title>
                      </rect>
                    );
                  })}
                  {totals[i] > 0 && (
                    <text x={x + bw / 2} y={y(totals[i]) - 4} textAnchor="middle" style={{ ...AXIS, fill: "var(--ink-900)", fontWeight: 600 }}>
                      {totals[i]}
                    </text>
                  )}
                  <text x={x + bw / 2} y={H - B + 16} textAnchor="middle" style={{ ...AXIS, fill: isExpired ? "var(--red-600)" : AXIS.fill }}>
                    {isExpired ? "Expired" : monthLabel(b)}
                  </text>
                  {!isExpired && (i === 1 || b.endsWith("-01")) && (
                    <text x={x + bw / 2} y={H - B + 30} textAnchor="middle" style={{ ...AXIS, fontSize: 10 }}>{b.slice(0, 4)}</text>
                  )}
                </g>
              );
            })}
          </svg>
          <Legend items={geoList.map((g) => [g, geoColor(g)])} />
        </>
      )}
    </ChartCard>
  );
}

// ---------- 4. Expiry timeline ----------

export function ExpiryTimeline({
  rows,
  thresholds,
  onOpen,
}: {
  rows: CertificationRow[];
  thresholds: Thresholds;
  onOpen: (r: CertificationRow) => void;
}) {
  const withExpiry = rows.filter((r) => r.expiresOn && r.status !== "Withdrawn");
  const noExpiry = rows.length - withExpiry.length;
  const lanes = sortGeos(withExpiry.map((r) => r.countryCode));
  const today = Date.parse(todayIso());
  const start = today - 90 * dayMs;
  const endD = new Date(today);
  endD.setUTCMonth(endD.getUTCMonth() + 24);
  const end = endD.getTime();

  const W = 900, L = 110, R = 16, T = 26, laneH = 34;
  const H = T + lanes.length * laneH + 26;
  const x = (t: number) => L + ((Math.min(Math.max(t, start), end) - start) / (end - start)) * (W - L - R);
  const ticks: number[] = [];
  const t0 = new Date(start);
  for (let d = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth() + 1, 1)); d.getTime() <= end; d.setUTCMonth(d.getUTCMonth() + 3))
    ticks.push(d.getTime());
  const laneCount = new Map<string, number>();

  return (
    <ChartCard
      title="Expiry timeline"
      sub={`Today − 3 months to + 24 months${noExpiry ? ` · ${noExpiry} without expiry date not shown` : ""}`}
      full
    >
      {withExpiry.length === 0 ? (
        <Empty />
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Certificate expiry timeline by geography">
            {/* windows: expired / expiring soon / renewal due */}
            <rect x={L} y={T - 8} width={x(today) - L} height={lanes.length * laneH + 8} fill="var(--chart-red)" opacity={0.1} />
            <rect x={x(today)} y={T - 8} width={x(today + thresholds.expiringSoonDays * dayMs) - x(today)} height={lanes.length * laneH + 8} fill="var(--chart-amber)" opacity={0.14} />
            <rect
              x={x(today + thresholds.expiringSoonDays * dayMs)}
              y={T - 8}
              width={x(today + thresholds.renewalDueDays * dayMs) - x(today + thresholds.expiringSoonDays * dayMs)}
              height={lanes.length * laneH + 8}
              fill="var(--chart-blue)"
              opacity={0.08}
            />
            {ticks.map((t) => {
              const d = new Date(t);
              return (
                <g key={t}>
                  <line x1={x(t)} x2={x(t)} y1={T - 8} y2={T + lanes.length * laneH} stroke={GRID} strokeDasharray="2 3" />
                  <text x={x(t)} y={H - 8} textAnchor="middle" style={AXIS}>
                    {`${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`}
                  </text>
                </g>
              );
            })}
            <line x1={x(today)} x2={x(today)} y1={T - 14} y2={T + lanes.length * laneH} stroke="var(--ink-900)" strokeWidth={1.5} />
            <text x={x(today)} y={T - 16} textAnchor="middle" style={{ ...AXIS, fill: "var(--ink-900)", fontWeight: 600 }}>Today</text>
            {lanes.map((g, li) => (
              <g key={g}>
                <line x1={L} x2={W - R} y1={T + li * laneH + laneH / 2} y2={T + li * laneH + laneH / 2} stroke={GRID} />
                <text x={L - 10} y={T + li * laneH + laneH / 2 + 4} textAnchor="end" style={{ ...AXIS, fill: "var(--ink-700)" }}>
                  {withExpiry.find((r) => r.countryCode === g)?.geography ?? g}
                </text>
              </g>
            ))}
            {withExpiry.map((r) => {
              const li = lanes.indexOf(r.countryCode);
              const n = laneCount.get(r.countryCode) ?? 0;
              laneCount.set(r.countryCode, n + 1);
              const t = Date.parse(r.expiresOn!);
              const clipped = t < start || t > end;
              const cy = T + li * laneH + laneH / 2 + ((n % 3) - 1) * 8;
              const color = CERT_STATUS_HEX[r.status] ?? "var(--chart-slate)";
              return (
                <circle
                  key={r.id}
                  cx={x(t)}
                  cy={cy}
                  r={5.5}
                  fill={clipped ? "transparent" : color}
                  stroke={color}
                  strokeWidth={clipped ? 2 : 1}
                  style={{ cursor: "pointer" }}
                  onClick={() => onOpen(r)}
                >
                  <title>
                    {`${r.productName} — ${r.certType} (${r.geography})\nExpires ${formatDate(r.expiresOn)} · ${r.status}${clipped ? " · outside the visible range" : ""}`}
                  </title>
                </circle>
              );
            })}
          </svg>
          <Legend
            items={[
              ...CERT_URGENCY.filter((s) => withExpiry.some((r) => r.status === s)).map((s) => [s, CERT_STATUS_HEX[s]] as [string, string]),
              [`Expiring soon window (${thresholds.expiringSoonDays} d)`, "color-mix(in srgb, var(--chart-amber) 35%, transparent)"],
              [`Renewal window (${thresholds.renewalDueDays} d)`, "color-mix(in srgb, var(--chart-blue) 30%, transparent)"],
            ]}
          />
          <p className="muted-note" style={{ marginTop: 6 }}>Click a dot to open the certificate. Hollow dots are outside the visible range.</p>
        </>
      )}
    </ChartCard>
  );
}

// ---------- 5. Product × geography heatmap ----------

export function CoverageHeatmap({ rows, onOpen }: { rows: CertificationRow[]; onOpen: (r: CertificationRow) => void }) {
  const geos = sortGeos(rows.map((r) => r.countryCode));
  const geoName = new Map(rows.map((r) => [r.countryCode, r.geography]));
  const products = new Map<string, { name: string; model: string; cells: Map<string, CertificationRow[]> }>();
  for (const r of rows) {
    const p = products.get(r.productId) ?? { name: r.productName, model: r.productModel, cells: new Map() };
    p.cells.set(r.countryCode, [...(p.cells.get(r.countryCode) ?? []), r]);
    products.set(r.productId, p);
  }
  const list = [...products.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  const short = (r: CertificationRow) =>
    r.status === "Expired" ? "Expired" : r.daysRemaining === null ? "No expiry" : r.status === "Suspended" || r.status === "Withdrawn" ? r.status : `${r.daysRemaining} d`;

  return (
    <ChartCard title="Registration coverage" sub={`${list.length} products × ${geos.length} geographies · most urgent certificate per cell`} full>
      {list.length === 0 ? (
        <Empty />
      ) : (
        <>
          <div className="table-wrap ct-heat-wrap">
            <table className="ct-heat">
              <thead>
                <tr>
                  <th>Product</th>
                  {geos.map((g) => (
                    <th key={g} title={geoName.get(g)}>{g}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map(([id, p]) => (
                  <tr key={id}>
                    <td className="ct-heat-product">
                      {p.name}
                      {p.model && <span className="muted-note"> · {p.model}</span>}
                    </td>
                    {geos.map((g) => {
                      const certs = [...(p.cells.get(g) ?? [])].sort(
                        (a, b) => CERT_URGENCY.indexOf(a.status) - CERT_URGENCY.indexOf(b.status) || (a.daysRemaining ?? Infinity) - (b.daysRemaining ?? Infinity),
                      );
                      const lead = certs[0];
                      if (!lead) return <td key={g} className="ct-heat-none">—</td>;
                      return (
                        <td key={g}>
                          <button
                            type="button"
                            className="ct-heat-cell"
                            style={{ background: CERT_STATUS_HEX[lead.status] ?? "var(--chart-slate)" }}
                            onClick={() => onOpen(lead)}
                            title={certs.map((c) => `${c.certType}: ${c.status}${c.expiresOn ? `, expires ${formatDate(c.expiresOn)}` : ""}`).join("\n")}
                          >
                            {short(lead)}
                            {certs.length > 1 && <sup> +{certs.length - 1}</sup>}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Legend
            items={CERT_URGENCY.filter((s) => rows.some((r) => r.status === s)).map((s) => [s, CERT_STATUS_HEX[s]] as [string, string])}
          />
        </>
      )}
    </ChartCard>
  );
}

// ---------- 6. Document review by product ----------

export const DOC_STATUS_HEX: Record<DocumentReviewStatus, string> = {
  Overdue: "var(--chart-red)",
  "Review needed": "var(--chart-purple)",
  "Due soon": "var(--chart-amber)",
  "No review date": "var(--chart-slate)",
  Current: "var(--chart-green)",
  "Review on change": "var(--chart-slate-soft)",
};
const DOC_KEYS: DocumentReviewStatus[] = ["Overdue", "Review needed", "Due soon", "No review date", "Current", "Review on change"];

export function DocumentReviewChart({
  documents,
  products,
}: {
  documents: Record<string, DocumentReviewRow[]>;
  products: { id: string; name: string }[];
}) {
  const rows = products
    .map((p) => {
      const docs = documents[p.id] ?? [];
      const row: Record<string, number | string> = { label: p.name };
      for (const k of DOC_KEYS) row[k] = docs.filter((d) => d.status === k).length;
      return { row: row as { label: string }, docs: docs.length, urgent: Number(row.Overdue) * 100 + Number(row["Review needed"]) * 10 + Number(row["Due soon"]) };
    })
    .filter((x) => x.docs > 0)
    .sort((a, b) => b.urgent - a.urgent || b.docs - a.docs)
    .map((x) => x.row);
  return (
    <div className="ct-chart-scroll">
      <StackedBars title="Document review by product" rows={rows} keys={DOC_KEYS} colors={DOC_STATUS_HEX} />
    </div>
  );
}

// ---------- 7. Most common gaps ----------

export function TopGapsChart({ gaps }: { gaps: TopGap[] }) {
  const max = Math.max(1, ...gaps.map((g) => g.count));
  return (
    <ChartCard title="Most common gaps" sub="Latest run per product and policy · top 10">
      {gaps.length === 0 ? (
        <Empty text="No gaps in the latest runs." />
      ) : (
        <>
          {gaps.map((g) => (
            <div className="ct-gap-row" key={`${g.kind}|${g.label}`} title={`${g.citation ? `${g.citation}\n` : ""}Products: ${g.products.join(", ")}`}>
              <div className="ct-gap-label">
                {g.kind === "Missing document" && <span className="ct-gap-tag">Missing doc</span>}
                <span>{g.label}</span>
                {g.area && g.kind === "Requirement" && <span className="muted-note"> · {g.area}</span>}
              </div>
              <div className="ct-stack-track" style={{ width: `${(g.count / max) * 100}%` }}>
                {g.notMet > 0 && <span style={{ width: `${(g.notMet / g.count) * 100}%`, background: "var(--chart-red)" }} />}
                {g.partial > 0 && <span style={{ width: `${(g.partial / g.count) * 100}%`, background: "var(--chart-amber)" }} />}
              </div>
              <strong style={{ color: "var(--ink-900)" }}>{g.count}</strong>
            </div>
          ))}
          <Legend items={[["Not met / missing", "var(--chart-red)"], ["Partially met", "var(--chart-amber)"]]} />
          <p className="muted-note" style={{ marginTop: 6 }}>Bar length = number of product / policy results with this gap. Hover for the products.</p>
        </>
      )}
    </ChartCard>
  );
}

// ---------- 8. Compliance trend ----------

export function ComplianceTrend({ trend }: { trend: TrendMonth[] }) {
  const keys = ["Compliant", "Needs review", "Gaps found"] as const;
  const max = Math.max(1, ...trend.map((t) => t.runs));
  const W = 760, H = 230, L = 28, R = 40, T = 16, B = 36;
  const pw = W - L - R, ph = H - T - B;
  const step = pw / Math.max(1, trend.length), bw = step * 0.6;
  const y = (v: number) => T + ph - (v / max) * ph;
  const yp = (p: number) => T + ph - (p / 100) * ph;
  const pts = trend
    .map((t, i) => (t.requirementsMetPct === null ? null : [L + i * step + step / 2, yp(t.requirementsMetPct)] as [number, number]))
    .filter((p): p is [number, number] => p !== null);
  const total = trend.reduce((n, t) => n + t.runs, 0);

  return (
    <ChartCard title="Compliance trend" sub={`All validation runs · last ${trend.length} months · ${total} runs`}>
      {total === 0 ? (
        <Empty text="No validation runs in this period." />
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Validation runs per month and requirements met">
            {[0, 50, 100].map((p) => (
              <g key={p}>
                <line x1={L} x2={W - R} y1={yp(p)} y2={yp(p)} stroke={GRID} />
                <text x={W - R + 6} y={yp(p) + 4} style={AXIS}>{p}%</text>
              </g>
            ))}
            <text x={L - 6} y={y(max) + 4} textAnchor="end" style={AXIS}>{max}</text>
            <text x={L - 6} y={y(0) + 4} textAnchor="end" style={AXIS}>0</text>
            {trend.map((t, i) => {
              const x = L + i * step + (step - bw) / 2;
              let acc = 0;
              return (
                <g key={t.month}>
                  {keys.map((k) => {
                    const v = t[k];
                    if (!v) return null;
                    const y0 = y(acc + v), h = y(acc) - y(acc + v);
                    acc += v;
                    return (
                      <rect key={k} x={x} y={y0} width={bw} height={h} fill={OVERALL_HEX[k]} opacity={0.85} rx={2}>
                        <title>{`${monthLabel(t.month)} ${t.month.slice(0, 4)} · ${k}: ${v}`}</title>
                      </rect>
                    );
                  })}
                  <text x={x + bw / 2} y={H - B + 16} textAnchor="middle" style={AXIS}>{monthLabel(t.month)}</text>
                  {(i === 0 || t.month.endsWith("-01")) && (
                    <text x={x + bw / 2} y={H - B + 30} textAnchor="middle" style={{ ...AXIS, fontSize: 10 }}>{t.month.slice(0, 4)}</text>
                  )}
                </g>
              );
            })}
            {pts.length > 1 && <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--brand)" strokeWidth={2} />}
            {trend.map((t, i) =>
              t.requirementsMetPct === null ? null : (
                <circle key={t.month} cx={L + i * step + step / 2} cy={yp(t.requirementsMetPct)} r={3.5} fill="var(--brand)">
                  <title>{`${monthLabel(t.month)} ${t.month.slice(0, 4)}: ${t.requirementsMetPct}% of requirements met (${t.runs} runs)`}</title>
                </circle>
              ),
            )}
          </svg>
          <Legend items={[...keys.map((k) => [`${k} (runs)`, OVERALL_HEX[k]] as [string, string]), ["Requirements met (%)", "var(--brand)"]]} />
        </>
      )}
    </ChartCard>
  );
}