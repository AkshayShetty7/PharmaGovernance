import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, Loader2, Plus, RefreshCw, Sparkles, Filter } from "lucide-react";
import { useToast } from "../components/Toast";
import PageHeader from "../components/PageHeader";
import LoadState from "../components/LoadState";
import { confirmDialog } from "../components/ConfirmDialog";
import GenerationLoader from "../components/GenerationLoader";
import { api, type DocumentsOverview as Overview } from "../api/client";
import Select from "../components/Select";

const POLL_MS = 5000;
/** The four documents Srikanth named; the other eight are behind "Show all 12". */
const MAIN = ["cer", "cep", "td-summary", "rmf"];

type Row = Overview["products"][number];
type Cell = Row["documents"][number];

/**
 * Documents across all products: one row per product, one column per document
 * type. Each product's documents are built from its latest assessed change.
 * Nothing is generated until the user clicks a Generate button.
 */
export default function DocumentsOverview() {
  const navigate = useNavigate();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Action results show as toasts (slide-in, bottom-right) instead of a box that pushes the page down.
  const toast = useToast();
  const setMessage = (m: { kind: "ok" | "error"; text: string } | null) => {
    if (m) (m.kind === "ok" ? toast.success : toast.error)(m.text);
  };
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [showNa, setShowNa] = useState(false);
  const [line, setLine] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      setData(await api.getDocumentsOverview());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load documents.");
    }
  }, []);

  useEffect(() => {
    const initDocs = async () => {
      await load();
    };
    initDocs();
  }, [load]);

  const running = (data?.products ?? []).some((p) => p.documents.some((d) => d.status === "queued" || d.status === "generating"));
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [running, load]);

  const columns = useMemo(
    () => (data?.templates ?? []).filter((t) => showAll || MAIN.includes(t.type)).sort((a, b) => (showAll ? 0 : MAIN.indexOf(a.type) - MAIN.indexOf(b.type))),
    [data, showAll],
  );
  const lines = useMemo(() => [...new Set((data?.products ?? []).map((p) => p.productLine).filter((l): l is string => !!l))].sort(), [data]);
  const rows = (data?.products ?? []).filter((p) => !line || p.productLine === line);

  const idle = (d: Cell) => d.status !== "queued" && d.status !== "generating";
  const recommendedOf = (p: Row) => p.documents.filter((d) => d.level === "recommended" && idle(d) && d.status !== "draft");
  const outOfDateOf = (p: Row) => p.documents.filter((d) => d.outOfDate && idle(d));

  /** Every generation goes through here — only after a click. */
  const run = async (items: { changeId: string; types: string[] }[], label: string, naCodes: string[] = []) => {
    const total = items.reduce((n, i) => n + i.types.length, 0);
    if (!total) return;
    let confirmNa = false;
    if (naCodes.length) {
      confirmNa = await confirmDialog({
        title: `Generate ${naCodes.join(", ")} anyway?`,
        message: "The regulation doesn't require this document for this device. Generate it only if you need it (e.g. planned market or reclassification).",
        confirmLabel: "Generate anyway",
      });
      if (!confirmNa) return;
    } else if (total > 5) {
      const ok = await confirmDialog({
        title: `Generate ${total} documents?`,
        message: `${label}. Each document is one AI call of about 20–60 seconds; they run one after another in the background.`,
        confirmLabel: `Generate ${total}`,
      });
      if (!ok) return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const r = await api.generateDocsBulk(items, confirmNa);
      setData(r.overview);
      const failed = r.results.filter((x) => x.error);
      const queued = r.results.reduce((n, x) => n + x.queued, 0);
      setMessage(
        failed.length
          ? { kind: "error", text: `${queued} queued. Not started for ${failed.map((f) => `${f.changeId} (${f.error})`).join("; ")}` }
          : { kind: "ok", text: `${queued} document${queued === 1 ? "" : "s"} queued — you can leave this page, generation continues in the background.` },
      );
      setSelected([]);
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Couldn't start generation." });
    } finally {
      setBusy(false);
    }
  };

  const selectedRows = rows.filter((p) => selected.includes(p.id) && p.ready && p.change);
  const bulkRecommended = selectedRows.map((p) => ({ changeId: p.change!.id, types: recommendedOf(p).map((d) => d.type) })).filter((i) => i.types.length);
  const allOutOfDate = rows.filter((p) => p.ready && p.change).map((p) => ({ changeId: p.change!.id, types: outOfDateOf(p).map((d) => d.type) })).filter((i) => i.types.length);
  const count = (items: { types: string[] }[]) => items.reduce((n, i) => n + i.types.length, 0);
  const selectable = rows.filter((p) => p.ready && p.change);

  const openDoc = (p: Row, d: Cell) => p.change && navigate(`/change-requests/${encodeURIComponent(p.change.id)}/generated-documents?doc=${d.type}`);

  return (
    <div className="fill-page">
      <PageHeader
        breadcrumb="Documents"
        title="Documents"
        subtitle="Regulatory documents for every product, built from its latest assessed change. Nothing is generated until you click Generate."
        action={
          <div className="topbar-actions" style={{ flexWrap: "wrap", alignItems: "center" }}>
            <label className="gen-na-toggle">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show all 12 document types
            </label>
            <label className="gen-na-toggle">
              <input type="checkbox" checked={showNa} onChange={(e) => setShowNa(e.target.checked)} /> Show not applicable
            </label>
            <Select aria-label="Product line" icon={Filter} prefix="Product line: " className="header-select" value={line} onChange={(e) => setLine(e.target.value)}>
              <option value="">All</option>
              {lines.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </Select>
            <button className="btn btn-secondary" disabled={busy || count(allOutOfDate) === 0} onClick={() => run(allOutOfDate, "Regenerate every out-of-date document")}>
              <RefreshCw /> Regenerate out of date ({count(allOutOfDate)})
            </button>
            <button className="btn btn-primary" disabled={busy || count(bulkRecommended) === 0} onClick={() => run(bulkRecommended, `Recommended documents for ${bulkRecommended.length} product(s)`)}>
              <Sparkles /> Generate recommended for selected ({count(bulkRecommended)})
            </button>
          </div>
        }
      />

      <div className="gen-legend" style={{ marginBottom: 12 }}>
        <span><span className="lvl-dot recommended" /> Recommended for the change</span>
        <span><span className="lvl-dot optional" /> Optional</span>
        <span><span className="lvl-dot na" /> Not applicable to the device</span>
      </div>


      <GenerationLoader
        starting={busy}
        items={(data?.products ?? []).flatMap((p) =>
          p.documents.filter((d) => d.status === "queued" || d.status === "generating").map((d) => `${d.code} · ${p.name}`),
        )}
        current={(() => {
          for (const p of data?.products ?? []) {
            const d = p.documents.find((x) => x.status === "generating");
            if (d) return `${d.code} for ${p.name}`;
          }
          return null;
        })()}
      />

      <LoadState loading={!data && !error} error={error} onRetry={load} skeleton="table" skeletonRows={8} skeletonCols={9} empty={data && data.products.length === 0 ? "No products yet" : undefined} emptyHint="Documents are built from a product's assessed changes. Add a device and submit a change to start." emptyIcon={FileText} emptyAction={{ label: "New change request", icon: Plus, onClick: () => navigate("/change-requests/new") }}>
        <div className="card scroll-card">
          <div className="table-wrap">
            <table className="data-table docs-grid">
              <thead>
                <tr>
                  <th style={{ width: 28 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all products"
                      checked={selectable.length > 0 && selectable.every((p) => selected.includes(p.id))}
                      onChange={(e) => setSelected(e.target.checked ? selectable.map((p) => p.id) : [])}
                    />
                  </th>
                  <th>Product</th>
                  <th>Based on change</th>
                  {columns.map((c) => (
                    <th key={c.type} title={c.title}>{c.code}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const rec = recommendedOf(p);
                  return (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          disabled={!p.ready || !p.change}
                          checked={selected.includes(p.id)}
                          onChange={(e) => setSelected((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                        />
                      </td>
                      <td>
                        <strong>{p.name}</strong>
                        <div className="muted-note">{[p.model, p.riskClass, p.markets].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td>
                        {p.change ? (
                          <button className="link-btn mono" onClick={() => navigate(`/change-requests/${encodeURIComponent(p.change!.id)}/generated-documents`)}>
                            {p.change.id}
                          </button>
                        ) : (
                          <span className="muted-note">No assessed change</span>
                        )}
                        {p.change?.changeType && <div className="muted-note">{p.change.changeType}</div>}
                        {!p.ready && p.change && <div className="muted-note" style={{ color: "var(--amber-600)" }}>{p.notReadyReason}</div>}
                      </td>
                      {columns.map((c) => {
                        const d = p.documents.find((x) => x.type === c.type)!;
                        return (
                          <td key={c.type}>
                            <DocCell
                              d={d}
                              hidden={d.level === "not-applicable" && !showNa && !d.latestVersion}
                              canGenerate={p.ready && !!p.change && !busy}
                              onOpen={() => openDoc(p, d)}
                              onGenerate={() =>
                                run([{ changeId: p.change!.id, types: [d.type] }], `${d.code} for ${p.name}`, d.level === "not-applicable" ? [d.code] : [])
                              }
                            />
                          </td>
                        );
                      })}
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: "6px 10px", fontSize: 12.5 }}
                          disabled={busy || !p.ready || !p.change || rec.length === 0}
                          title={!p.change ? p.notReadyReason ?? undefined : rec.map((d) => d.code).join(", ")}
                          onClick={() => run([{ changeId: p.change!.id, types: rec.map((d) => d.type) }], `Recommended documents for ${p.name}`)}
                        >
                          <Sparkles /> Recommended ({rec.length})
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </LoadState>
    </div>
  );
}

function DocCell({
  d,
  hidden,
  canGenerate,
  onOpen,
  onGenerate,
}: {
  d: Cell;
  hidden: boolean;
  canGenerate: boolean;
  onOpen: () => void;
  onGenerate: () => void;
}) {
  if (hidden) return <span className="doc-cell na" title={d.levelReason ?? "Not applicable"}>N/A</span>;
  const working = d.status === "queued" || d.status === "generating";
  const label =
    d.status === "queued" ? "Queued"
    : d.status === "generating" ? "Generating"
    : d.status === "failed" ? "Failed"
    : d.status === "draft" ? (d.outOfDate ? `v${d.latestVersion} · out of date` : `v${d.latestVersion}`)
    : "—";
  const tone =
    d.status === "failed" ? "failed" : working ? "working" : d.status === "draft" ? (d.outOfDate ? "stale" : "done") : "none";
  const title = [
    `${d.code} — ${d.title}`,
    d.level === "recommended" ? `Recommended: ${d.levelReason}` : d.level === "not-applicable" ? `Not applicable: ${d.levelReason}` : "Optional for this change",
    d.error ? `Error: ${d.error}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div className={`doc-cell level-${d.level} ${tone}`} title={title}>
      <span className={`lvl-dot ${d.level === "not-applicable" ? "na" : d.level}`} />
      {d.latestVersion ? (
        <button className="link-btn" onClick={onOpen}>{label}</button>
      ) : (
        <span>{working ? <Loader2 size={12} className="spin" /> : null} {label}</span>
      )}
      {!working && (
        <button
          className="doc-cell-gen"
          disabled={!canGenerate}
          aria-label={`${d.latestVersion ? "Regenerate" : "Generate"} ${d.code}`}
          title={d.latestVersion ? "Regenerate" : "Generate"}
          onClick={onGenerate}
        >
          {d.latestVersion ? <RefreshCw size={12} /> : <Sparkles size={12} />}
        </button>
      )}
    </div>
  );
}