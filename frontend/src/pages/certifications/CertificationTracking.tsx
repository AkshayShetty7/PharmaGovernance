import { Fragment, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronRight, Search } from "lucide-react";
import PageHeader from "../../components/PageHeader";
import LoadState from "../../components/LoadState";
import CountUp, { Trend } from "../../components/CountUp";
import { CertStatusPill, Pill } from "../../components/Pill";
import { useApi } from "../../api/useApi";
import {
  certificationApi,
  formatDays,
  type CertificationRow,
  type CertificationStatus,
  type DocumentReviewRow,
  type DocumentReviewStatus,
} from "../../api/certifications";
import { overallColor } from "../../api/compliance";
import { formatDate } from "../../utils/formatDate";
import { CoverageHeatmap, DocumentReviewChart, ExpiryTimeline, RenewalPipeline } from "../reports/Charts";
import "./certifications.css";
import UiSelect from "../../components/Select";

type Period = "" | "expired" | "soon" | "due" | "year" | "none";

const EMPTY = {
  product: "",
  geography: "",
  authority: "",
  status: "",
  period: "" as Period,
  pathway: "",
  docStatus: "" as "" | DocumentReviewStatus,
};

/** Days column with the same colour logic as the status (overdue red, within "soon" amber). */
export function DaysCell({ days, soon }: { days: number | null; soon: number }) {
  const cls = days === null ? "" : days < 0 ? " overdue" : days <= soon ? " soon" : "";
  return <span className={"ct-days" + cls}>{formatDays(days)}</span>;
}

/** Most urgent first — decides the product's summary status and the product order. */
const CERT_URGENCY: CertificationStatus[] = [
  "Expired",
  "Expiring Soon",
  "Recertification Due",
  "Renewal Due",
  "Suspended",
  "Active",
  "Withdrawn",
];
const DOC_STATUSES: DocumentReviewStatus[] = [
  "Overdue",
  "Review needed",
  "Due soon",
  "No review date",
  "Current",
  "Review on change",
];
const docStatusColor: Record<DocumentReviewStatus, "red" | "purple" | "amber" | "gray" | "green"> = {
  Overdue: "red",
  "Review needed": "purple",
  "Due soon": "amber",
  "No review date": "gray",
  Current: "green",
  "Review on change": "gray",
};

interface ProductGroup {
  productId: string;
  productName: string;
  productModel: string;
  certs: CertificationRow[];
  /** The certificate that drives the summary (most urgent status, then nearest expiry). */
  lead: CertificationRow;
  geographies: string[];
  docs: DocumentReviewRow[];
}

const urgency = (r: CertificationRow) => CERT_URGENCY.indexOf(r.status);
const byUrgency = (a: CertificationRow, b: CertificationRow) =>
  urgency(a) - urgency(b) || (a.daysRemaining ?? Infinity) - (b.daysRemaining ?? Infinity);
const docCount = (docs: DocumentReviewRow[], s: DocumentReviewStatus) => docs.filter((d) => d.status === s).length;

/** Shown as the "Certification Tracking" tab of Reports (`embedded` hides the page header). */
export default function CertificationTracking({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const data = useApi(certificationApi.tracking);
  const [q, setQ] = useState("");
  const [f, setF] = useState({ ...EMPTY, status: params.get("status") ?? "" });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Panels stay mounted after their first open, so closing can animate too.
  const [mounted, setMounted] = useState<Set<string>>(new Set());
  const openSet = (ids: Set<string>) => {
    const fresh = [...ids].filter((id) => !mounted.has(id));
    if (!fresh.length) {
      setExpanded(ids);
      return;
    }
    // First open: mount the panel closed, then open it on the next frame so it animates
    // exactly like later opens (otherwise it appears instantly the first time).
    setMounted((m) => new Set([...m, ...fresh]));
    requestAnimationFrame(() => requestAnimationFrame(() => setExpanded(ids)));
  };
  const [showCharts, setShowCharts] = useState(true);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const d = data.data;
  const t = d?.thresholds ?? { expiringSoonDays: 90, renewalDueDays: 180 };

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const inPeriod = (r: CertificationRow) => {
      const days = r.daysRemaining;
      switch (f.period) {
        case "expired": return r.status === "Expired";
        case "soon": return days !== null && days >= 0 && days <= t.expiringSoonDays;
        case "due": return days !== null && days >= 0 && days <= t.renewalDueDays;
        case "year": return days !== null && days >= 0 && days <= 365;
        case "none": return days === null;
        default: return true;
      }
    };
    return (d?.rows ?? []).filter(
      (r) =>
        (!f.product || r.productName === f.product) &&
        (!f.geography || r.countryCode === f.geography) &&
        (!f.authority || r.authority === f.authority) &&
        (!f.status || r.status === f.status) &&
        (!f.pathway || r.renewalRequirement === f.pathway) &&
        inPeriod(r) &&
        (!s ||
          [r.productName, r.productModel, r.certType, r.certNumber ?? "", r.geography, r.authority]
            .join(" ")
            .toLowerCase()
            .includes(s)),
    );
  }, [d, f, q, t.expiringSoonDays, t.renewalDueDays]);

  /** One group per product: its matching certificates and its documents. */
  const groups = useMemo(() => {
    const m = new Map<string, CertificationRow[]>();
    for (const r of rows) m.set(r.productId, [...(m.get(r.productId) ?? []), r]);
    const out: ProductGroup[] = [];
    for (const [productId, certs] of m) {
      const sorted = [...certs].sort(byUrgency);
      const allDocs = d?.documents?.[productId] ?? [];
      const docs = f.docStatus ? allDocs.filter((x) => x.status === f.docStatus) : allDocs;
      if (f.docStatus && !docs.length) continue;
      out.push({
        productId,
        productName: sorted[0].productName,
        productModel: sorted[0].productModel,
        certs: sorted,
        lead: sorted[0],
        geographies: [...new Set(sorted.map((c) => c.geography))],
        docs,
      });
    }
    return out.sort(
      (a, b) =>
        byUrgency(a.lead, b.lead) ||
        docCount(b.docs, "Overdue") - docCount(a.docs, "Overdue") ||
        a.productName.localeCompare(b.productName),
    );
  }, [rows, d, f.docStatus]);

  const filterStatus = (status: string) => {
    setF({ ...EMPTY, status });
    const next = new URLSearchParams(params); // keep ?tab=… when shown inside Reports
    if (status) next.set("status", status);
    else next.delete("status");
    setParams(next, { replace: true });
    document.getElementById("ct-table")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const filterDocs = (docStatus: DocumentReviewStatus) => {
    setF({ ...EMPTY, docStatus });
    document.getElementById("ct-table")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const open = (r: CertificationRow) => navigate(`/certifications/${r.id}`);
  const toggle = (id: string) => {
    const n = new Set(expanded);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    openSet(n);
  };
  const active = Object.values(f).some(Boolean) || q;
  const allOpen = groups.length > 0 && groups.every((g) => expanded.has(g.productId));
  const ds = d?.documentSummary;

  return (
    <div>
      {!embedded && <PageHeader
        breadcrumb="Reports / Certification Tracking"
        title="Certification Tracking"
        subtitle="Registered products, their certifications by geography, and what is due for renewal or recertification."
      />}
      <LoadState loading={data.loading} error={data.error} onRetry={data.reload} skeleton="stats">
        {d && (
          <>
            <div className="stat-grid six">
              <Kpi label="Registered Products" value={d.summary.totalRegisteredProducts} sub={`${d.summary.totalCertifications} certification records`} />
              <Kpi label="Active Certifications" value={d.summary.activeCertifications} sub="Not expired" tone="green" />
              <Kpi label="Expiring Soon" value={d.summary.expiringSoon} sub={`Within ${t.expiringSoonDays} days`} tone="amber" onClick={() => filterStatus("Expiring Soon")} />
              <Kpi label="Expired" value={d.summary.expired} sub="Past expiry date" tone="red" onClick={() => filterStatus("Expired")} />
              <Kpi
                label="Renewals / Recerts Due"
                value={d.summary.renewalsDue}
                sub={`${t.expiringSoonDays + 1}–${t.renewalDueDays} days to expiry`}
                onClick={() => {
                  setF({ ...EMPTY, period: "due" });
                  document.getElementById("ct-table")?.scrollIntoView({ behavior: "smooth" });
                }}
              />
              <Kpi label="Geographies Covered" value={d.summary.countriesCovered} sub="Excluding global QMS certificates" />
            </div>

            {ds && ds.total > 0 && (
              <div className="ct-docbar">
                <span className="ct-docbar-label">Document reviews ({ds.total} documents)</span>
                {(
                  [
                    ["Overdue", ds.overdue],
                    ["Review needed", ds.reviewNeeded],
                    ["Due soon", ds.dueSoon],
                    ["No review date", ds.noReviewDate],
                    ["Current", ds.current],
                    ["Review on change", ds.onChange],
                  ] as [DocumentReviewStatus, number][]
                ).map(([s, n]) => (
                  <button key={s} type="button" className="ct-docbar-chip" onClick={() => filterDocs(s)} disabled={!n}>
                    <Pill color={docStatusColor[s]} plain={s === "Review on change"}>{s}</Pill>
                    <b>{n}</b>
                  </button>
                ))}
                {ds.assumedDates > 0 && (
                  <span className="muted-note">{ds.assumedDates} review dates are demo assumptions (marked “Demo – assumed”).</span>
                )}
              </div>
            )}
            {d.documentReviewError && (
              <p className="muted-note" style={{ color: "var(--red-600)" }}>
                Document review status couldn't be loaded: {d.documentReviewError}
              </p>
            )}

            <div className="ct-charts-head">
              <span className="muted-note">Charts follow the filters below.</span>
              <span className="btn-ghost" style={{ cursor: "pointer" }} onClick={() => setShowCharts((v) => !v)}>
                {showCharts ? "Hide charts" : "Show charts"}
              </span>
            </div>
            {showCharts && (
              <div className="ct-chart-grid">
                <RenewalPipeline rows={rows} />
                <DocumentReviewChart
                  documents={d.documents ?? {}}
                  products={groups.map((g) => ({ id: g.productId, name: g.productName }))}
                />
                <ExpiryTimeline rows={rows} thresholds={t} onOpen={open} />
                <CoverageHeatmap rows={rows} onOpen={open} />
              </div>
            )}

            <div className="card" id="ct-table">
              <div className="card-header">
                <div className="card-title">Product Certifications &amp; Documents</div>
                <span className="muted-note">
                  {groups.length} products · {rows.length} of {d.rows.length} certifications
                </span>
              </div>
              <div className="filter-grid">
                <Select label="Product" value={f.product} onChange={set("product")} options={d.filterOptions.products.map((x) => [x, x])} />
                <Select label="Geography" value={f.geography} onChange={set("geography")} options={d.filterOptions.geographies.map((g) => [g.code, g.name])} />
                <Select label="Regulatory authority" value={f.authority} onChange={set("authority")} options={d.filterOptions.authorities.map((x) => [x, x])} />
                <Select label="Certification status" value={f.status} onChange={set("status")} options={d.filterOptions.statuses.map((x) => [x, x])} />
                <Select
                  label="Expiry period"
                  value={f.period}
                  onChange={set("period")}
                  options={[
                    ["expired", "Expired"],
                    ["soon", `Next ${t.expiringSoonDays} days`],
                    ["due", `Next ${t.renewalDueDays} days`],
                    ["year", "Next 12 months"],
                    ["none", "No expiry date"],
                  ]}
                />
                <Select label="Renewal / recertification" value={f.pathway} onChange={set("pathway")} options={d.filterOptions.pathways.map((x) => [x, x])} />
                <Select label="Document review" value={f.docStatus} onChange={set("docStatus")} options={DOC_STATUSES.map((x) => [x, x])} />
              </div>
              <div className="ct-toolbar">
                <div className="search-box">
                  <Search size={15} style={{ color: "var(--ink-400)" }} />
                  <input
                    type="text"
                    value={q}
                    placeholder="Search product, certificate, number…"
                    onChange={(e) => setQ(e.target.value)}
                    style={{ border: "none", boxShadow: "none" }}
                  />
                </div>
                <span
                  className="btn-ghost"
                  style={{ cursor: "pointer" }}
                  onClick={() => openSet(allOpen ? new Set() : new Set(groups.map((g) => g.productId)))}
                >
                  {allOpen ? "Collapse all" : "Expand all"}
                </span>
                {active && (
                  <span
                    className="btn-ghost"
                    style={{ cursor: "pointer" }}
                    onClick={() => {
                      setF(EMPTY);
                      setQ("");
                      const next = new URLSearchParams(params);
                      next.delete("status");
                      setParams(next, { replace: true });
                    }}
                  >
                    Clear filters
                  </span>
                )}
              </div>
              {d.rows.length === 0 ? (
                <p style={{ fontSize: 13, color: "var(--ink-500)" }}>
                  No tracked certifications yet. Add certificates with a geography on a product's page.
                </p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 28 }} />
                        <th>Product</th>
                        <th>Product ID</th>
                        <th>Certifications</th>
                        <th>Geographies</th>
                        <th>Nearest Expiry</th>
                        <th>Days Remaining</th>
                        <th>Status</th>
                        <th>Documents</th>
                        <th>Next Required Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((g) => {
                        const isOpen = expanded.has(g.productId);
                        const withExpiry = g.certs.filter((c) => c.expiresOn).sort(byUrgency);
                        const nearest = withExpiry[0] ?? null;
                        return (
                          <Fragment key={g.productId}>
                            <tr className={"clickable ct-group-row" + (isOpen ? " open" : "")} onClick={() => toggle(g.productId)} aria-expanded={isOpen}>
                              <td><ChevronRight size={16} className={"ct-chevron" + (isOpen ? " open" : "")} /></td>
                              <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{g.productName}</td>
                              <td className="mono">{g.productModel || "—"}</td>
                              <td>{g.certs.length}</td>
                              <td style={{ fontSize: 12.5 }}>{g.geographies.join(", ")}</td>
                              <td>{nearest ? formatDate(nearest.expiresOn) : "No expiry"}</td>
                              <td>{nearest ? <DaysCell days={nearest.daysRemaining} soon={t.expiringSoonDays} /> : "—"}</td>
                              <td><CertStatusPill status={g.lead.status} /></td>
                              <td><DocSummary docs={g.docs} /></td>
                              <td className="ct-action">{g.lead.nextAction}</td>
                            </tr>
                            {mounted.has(g.productId) && (
                              <tr className={"ct-expand-row" + (isOpen ? " open" : "")} aria-hidden={!isOpen}>
                                <td colSpan={10}>
                                  <div className="ct-expand">
                                    <div className="ct-expand-inner">
                                      <ProductPanel
                                        group={g}
                                        soon={t.expiringSoonDays}
                                        onOpen={open}
                                        onReviewed={data.reload}
                                        disclaimer={d.documentStandardsDisclaimer}
                                        docFilter={f.docStatus}
                                      />
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                      {groups.length === 0 && (
                        <tr>
                          <td colSpan={10} style={{ color: "var(--ink-500)" }}>No products match these filters.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="muted-note" style={{ marginTop: 10 }}>
                Status thresholds: Expiring Soon ≤ {t.expiringSoonDays} days; Renewal / Recertification Due ≤ {t.renewalDueDays} days
                (by the pathway set on the certificate). Certificates without an expiry date (e.g. FDA 510(k)) stay Active.
                Each product row shows its most urgent certificate; open it to see all certificates and documents.
              </p>
            </div>
          </>
        )}
      </LoadState>
    </div>
  );
}

/** Compact document status for the product row, e.g. "12 docs · 1 overdue · 2 review needed". */
function DocSummary({ docs }: { docs: DocumentReviewRow[] }) {
  if (!docs.length) return <span className="muted-note">No documents</span>;
  const parts: [DocumentReviewStatus, number][] = (["Overdue", "Review needed", "Due soon"] as DocumentReviewStatus[])
    .map((s) => [s, docCount(docs, s)] as [DocumentReviewStatus, number])
    .filter(([, n]) => n > 0);
  return (
    <div className="ct-docsum">
      <span>{docs.length} doc{docs.length === 1 ? "" : "s"}</span>
      {parts.length === 0 ? (
        <Pill color="green">No reviews due</Pill>
      ) : (
        parts.map(([s, n]) => (
          <Pill key={s} color={docStatusColor[s]}>
            {n} {s.toLowerCase()}
          </Pill>
        ))
      )}
    </div>
  );
}

function ProductPanel({
  group,
  soon,
  onOpen,
  onReviewed,
  disclaimer,
  docFilter,
}: {
  group: ProductGroup;
  soon: number;
  onOpen: (r: CertificationRow) => void;
  onReviewed: () => void;
  disclaimer: string | null;
  docFilter: string;
}) {
  return (
    <div className="ct-panel">
      <div className="ct-section-title">Certifications ({group.certs.length})</div>
      <div className="table-wrap">
        <table className="data-table ct-subtable">
          <thead>
            <tr>
              <th>Geography</th>
              <th>Regulatory Authority</th>
              <th>Certification / Registration</th>
              <th>Number</th>
              <th>Certified</th>
              <th>Expiry</th>
              <th>Status</th>
              <th>Renewal / Recert.</th>
              <th>Days Remaining</th>
              <th>Compliance</th>
              <th>Next Required Action</th>
            </tr>
          </thead>
          <tbody>
            {group.certs.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => onOpen(r)}>
                <td>{r.geography}</td>
                <td>{r.authority}</td>
                <td>{r.certType}</td>
                <td className="mono">{r.certNumber ?? "—"}</td>
                <td>{formatDate(r.issuedOn)}</td>
                <td>{r.expiresOn ? formatDate(r.expiresOn) : "No expiry"}</td>
                <td><CertStatusPill status={r.status} /></td>
                <td>{r.renewalRequirement}</td>
                <td><DaysCell days={r.daysRemaining} soon={soon} /></td>
                <td>
                  {r.latestValidation ? (
                    <Pill color={overallColor[r.latestValidation.overallStatus]}>{r.latestValidation.overallStatus}</Pill>
                  ) : (
                    <span className="muted-note">{r.reassessmentSupported ? "Not validated" : "—"}</span>
                  )}
                </td>
                <td className="ct-action">{r.nextAction}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ct-section-title">
        Documents ({group.docs.length}{docFilter ? ` · ${docFilter}` : ""})
      </div>
      {group.docs.length === 0 ? (
        <p className="muted-note">No documents on file for this product. Upload them on the product page.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table ct-subtable">
            <thead>
              <tr>
                <th>Document</th>
                <th>Review Cycle</th>
                <th>Last Reviewed</th>
                <th>Next Review Due</th>
                <th>Days</th>
                <th>Status</th>
                <th>Why</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {group.docs.map((doc) => (
                <DocRow key={doc.id} doc={doc} productId={group.productId} onReviewed={onReviewed} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {group.docs.some((x) => x.standardsIssues.length) && disclaimer && (
        <p className="muted-note" style={{ marginTop: 6 }}>{disclaimer}</p>
      )}
    </div>
  );
}

const SOURCE_LABEL = { manual: "Recorded", document: "From document", assumed: "Demo – assumed" } as const;
const CYCLE_SOURCE = { recorded: "set on document", document: "stated in document", default: "default for type" } as const;

function DocRow({ doc, productId, onReviewed }: { doc: DocumentReviewRow; productId: string; onReviewed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const periodic = doc.cycle !== "On change";

  const record = async () => {
    const today = new Date().toISOString().slice(0, 10);
    if (!window.confirm(`Record a review of ${doc.fileName} dated today (${today})?`)) return;
    setBusy(true);
    setError(null);
    try {
      await certificationApi.recordDocumentReview(productId, doc.id, { lastReviewedOn: today });
      onReviewed();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const why: string[] = [];
  for (const s of doc.standardsIssues) why.push(`Cites ${s.cited}; reference is ${s.expected}.`);
  if (doc.status === "Overdue") why.push(`${doc.cycle} review was due ${formatDate(doc.dueOn)}.`);
  if (doc.status === "No review date") why.push(`${doc.cycle} review expected, but no review is recorded or stated in the document.`);
  if (doc.status === "Review on change") why.push("No periodic review: review when the design, materials, software or intended use change.");

  return (
    <tr>
      <td>
        <div style={{ fontWeight: 600, color: "var(--ink-900)" }}>{doc.docType}</div>
        <div className="muted-note">{doc.fileName}</div>
      </td>
      <td>
        {doc.cycle}
        <div className="muted-note" title={doc.cycleEvidence ?? undefined}>{CYCLE_SOURCE[doc.cycleSource]}</div>
      </td>
      <td>
        {doc.lastReviewedOn ? formatDate(doc.lastReviewedOn) : <span className="muted-note">—</span>}
        {doc.lastReviewedSource && (
          <div
            className={"ct-src" + (doc.lastReviewedSource === "assumed" ? " assumed" : "")}
            title={doc.lastReviewedEvidence ?? doc.note ?? undefined}
          >
            {SOURCE_LABEL[doc.lastReviewedSource]}
          </div>
        )}
      </td>
      <td>{doc.dueOn ? formatDate(doc.dueOn) : <span className="muted-note">{periodic ? "—" : "On change"}</span>}</td>
      <td>{doc.daysToDue === null ? "—" : <DaysCell days={doc.daysToDue} soon={doc.cycle === "Quarterly" ? 30 : 90} />}</td>
      <td>
        <Pill color={docStatusColor[doc.status]} plain={doc.status === "Review on change"}>{doc.status}</Pill>
      </td>
      <td className="ct-why">
        {why.map((w) => <div key={w}>{w}</div>)}
        {doc.lastReviewedEvidence && <div className="ct-excerpt">“{doc.lastReviewedEvidence}”</div>}
        {error && <div style={{ color: "var(--red-600)" }}>{error}</div>}
      </td>
      <td>
        {periodic && (
          <button type="button" className="btn-ghost ct-review-btn" disabled={busy} onClick={record}>
            {busy ? "Saving…" : "Record review"}
          </button>
        )}
      </td>
    </tr>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  sub: string;
  tone?: "red" | "green" | "amber";
  onClick?: () => void;
}) {
  return (
    <div className={"stat-card" + (onClick ? " clickable" : "")} onClick={onClick} role={onClick ? "button" : undefined}>
      <div className="stat-label">{label}</div>
      <div className={"stat-value" + (tone ? ` ${tone}` : "")}>
        <CountUp value={value} />
      </div>
      <Trend text={sub} />
    </div>
  );
}

export function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  options: [string, string][];
}) {
  return (
    <div className="field">
      <div className="field-label">{label}</div>
      <UiSelect value={value} onChange={onChange}>
        <option value="">All</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </UiSelect>
    </div>
  );
}
