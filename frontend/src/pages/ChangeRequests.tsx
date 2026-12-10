import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Archive, ArrowDown, ArrowRight, ArrowUp, ChevronDown, ChevronsUpDown, Check, Download, ExternalLink, GitPullRequest, Plus, SearchX, X } from "lucide-react";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import { confirmDialog } from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import { BulkBar, FilterChips, Pager, RowActions, RowCheck, SortTh, type FilterChip } from "../components/table/DataTable";
import { csvName, downloadCsv, useColumnResize, usePaged, useSelection, useSort } from "../components/table/tableHooks";
import { RiskPill, StatusPill, impactColor } from "../components/Pill";
import LoadState from "../components/LoadState";
import { api, type ChangeSearchFilters, type ChangeSearchResult } from "../api/client";
import { useApi } from "../api/useApi";
import { formatDate } from "../utils/formatDate";
import Select from "../components/Select";

const EMPTY: ChangeSearchFilters = {
  q: "",
  productLine: "",
  owner: "",
  status: "",
  risk: "",
  country: "",
  impact: "",
  from: "",
  to: "",
};

const RISK_RANK: Record<string, number> = { High: 3, Medium: 2, Low: 1, Pending: 0 };

const RISK_OPTIONS = [
  { value: "", label: "All" },
  { value: "High", label: "High" },
  { value: "Medium", label: "Medium" },
  { value: "Low", label: "Low" },
];

/**
 * "Risk" column header with an arrow that opens a small centred menu (All / High / Medium / Low).
 * The menu is position:fixed so the table's horizontal-scroll wrapper can never clip it.
 */
function RiskFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const toggle = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: r.left });
    setOpen((o) => !o);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={value ? `Risk: ${value} (click to change)` : "Filter by risk"}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 2,
          padding: 0,
          border: 0,
          background: "transparent",
          font: "inherit",
          letterSpacing: "inherit",
          textTransform: "inherit",
          color: "inherit",
          cursor: "pointer",
        }}
      >
        Risk
        <span
          style={{
            width: 22,
            height: 22,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 6,
            background: value ? "var(--brand-light)" : "transparent",
            color: value ? "var(--brand)" : "var(--ink-500)",
          }}
        >
          <ChevronDown size={16} style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform 0.2s ease" }} />
        </span>
      </button>
      {open && (
        <div
          ref={menuRef}
          role="listbox"
          aria-label="Risk"
          className="ui-select-menu"
          style={{
            top: pos.top,
            left: pos.left,
            minWidth: 150,
            /* reset the header's bold / uppercase so it matches the other dropdowns */
            fontSize: 13.5,
            fontWeight: 400,
            textTransform: "none",
            letterSpacing: "normal",
            lineHeight: "normal",
          }}
        >
          {RISK_OPTIONS.map((o) => {
            const active = o.value === value;
            return (
              <div
                key={o.label}
                role="option"
                aria-selected={active}
                className={"ui-select-option" + (active ? " selected" : "")}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                <span className="ui-select-check">{active && <Check size={15} />}</span>
                <span className="ui-select-label">{o.label}</span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/**
 * Change search: filter change requests by keyword, product line and
 * submission date. Filtering runs on the server, so it keeps working with
 * thousands of changes.
 */
export default function ChangeRequests() {
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState<ChangeSearchFilters>(EMPTY);
  const [applied, setApplied] = useState<ChangeSearchFilters>(EMPTY);
  const { data, loading, error, reload } = useApi(() => api.searchChangeRequests(applied), [applied]);
  // Keep the last dropdown options while a new search is loading (data is null then).
  const lastOptions = useRef<ChangeSearchResult["options"] | null>(null);
  if (data) lastOptions.current = data.options;
  const opts = data?.options ?? lastOptions.current;

  const set = (k: keyof ChangeSearchFilters) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  // No Search / Reset buttons: the search runs automatically shortly after the user changes a field.
  useEffect(() => {
    const t = setTimeout(() => {
      setApplied((prev) => (JSON.stringify(prev) === JSON.stringify(form) ? prev : { ...form }));
    }, 350);
    return () => clearTimeout(t);
  }, [form]);
  const submit = (e: FormEvent) => e.preventDefault(); // Enter key just keeps the page from reloading

  const select = (k: keyof ChangeSearchFilters, label: string, values: { value: string; label: string }[]) => (
    <div className="field">
      <div className="field-label">{label}</div>
      <Select value={form[k]} onChange={set(k)} menuClassName={k === "productLine" ? "slim-scroll" : undefined}>
        <option value="">All</option>
        {values.map((v) => (
          <option key={v.value} value={v.value}>{v.label}</option>
        ))}
      </Select>
    </div>
  );
  const plain = (xs: readonly string[] | undefined) => (xs ?? []).map((x) => ({ value: x, label: x }));

  // --- table: sort, resize, select, page, export, archive ---
  const results = useMemo(() => data?.results ?? [], [data]);
  const { sorted, sort, toggle: toggleSort } = useSort(results, {
    id: (r) => r.id,
    product: (r) => r.product,
    productLine: (r) => r.productLine,
    changeType: (r) => r.changeType,
    risk: (r) => RISK_RANK[r.risk] ?? 0,
    status: (r) => r.status,
    countries: (r) => r.countries.length,
    owner: (r) => r.owner,
    submitted: (r) => r.submitted,
  });
  const paged = usePaged(sorted, applied);
  const tableRef = useRef<HTMLTableElement>(null);
  const resize = useColumnResize(tableRef);
  const sel = useSelection(results.map((r) => r.id));
  const pageIds = paged.pageRows.map((r) => r.id);
  const pageState = sel.state(pageIds);

  const exportRows = (rows: typeof results) =>
    downloadCsv(
      csvName("change-requests"),
      ["Change ID", "PLM ref", "Product", "Model", "Product line", "Change type", "Risk", "Status", "Countries", "Owner", "Submitted"],
      rows.map((r) => [
        r.id, r.plmRef, r.product, r.model, r.productLine, r.changeType, r.risk, r.status,
        r.countries.map((c) => `${c.country} (${c.impact})`).join("; "), r.owner, r.submitted ? formatDate(r.submitted) : "",
      ]),
    );

  const archive = async (ids: string[]) => {
    if (!ids.length) return;
    const one = ids.length === 1;
    const ok = await confirmDialog({
      title: one ? `Archive ${ids[0]}?` : `Archive ${ids.length} change requests?`,
      message: "They are removed from the app. The records and their audit trail are kept for compliance.",
      confirmLabel: "Archive",
      danger: true,
    });
    if (!ok) return;
    const failed: string[] = [];
    for (const id of ids) {
      try {
        await api.deleteChangeRequest(id);
      } catch {
        failed.push(id);
      }
    }
    const done = ids.length - failed.length;
    if (done) toast.success(one ? `${ids[0]} archived` : `${done} change request${done === 1 ? "" : "s"} archived`);
    if (failed.length) toast.error(`Couldn't archive ${failed.join(", ")}`, "Try again in a moment.");
    sel.clear();
    reload();
  };

  // Active filters as removable chips.
  const chips: FilterChip[] = [
    form.q && { key: "q", label: "Search", value: `“${form.q}”`, onRemove: () => setForm((f) => ({ ...f, q: "" })) },
    form.productLine && { key: "pl", label: "Product line", value: form.productLine, onRemove: () => setForm((f) => ({ ...f, productLine: "" })) },
    form.risk && { key: "risk", label: "Risk", value: form.risk, onRemove: () => setForm((f) => ({ ...f, risk: "" })) },
    form.from && { key: "from", label: "From", value: formatDate(form.from), onRemove: () => setForm((f) => ({ ...f, from: "" })) },
    form.to && { key: "to", label: "To", value: formatDate(form.to), onRemove: () => setForm((f) => ({ ...f, to: "" })) },
  ].filter(Boolean) as FilterChip[];

  return (
    <div className="cr-page">
      <PageHeader
        breadcrumb="Change Requests"
        title="Change Requests"
        subtitle="Search product changes and see their assessment status in every country."
      />

      <form className="card search-panel" onSubmit={submit} style={{ marginBottom: "24px" }}>
        <div className="filter-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", marginBottom: 0, alignItems: "end" }}>
          <div className="field">
            <div className="field-label">Change ID, product or keyword</div>
            <input type="text" value={form.q} onChange={set("q")} placeholder="e.g. CHG-1004, ECN-2026-0142, battery" maxLength={200} />
          </div>
          {select("productLine", "Product line / business unit", plain(opts?.productLines))}
          <div className="field">
            <div className="field-label">Submitted from</div>
            <input type="date" value={form.from} onChange={set("from")} />
          </div>
          <div className="field">
            <div className="field-label">Submitted to</div>
            <input type="date" value={form.to} onChange={set("to")} />
          </div>
        </div>
      </form>

      <FilterChips chips={chips} onClearAll={() => setForm(EMPTY)} />

      <LoadState loading={loading} error={error} onRetry={reload} skeleton="table" skeletonRows={8} skeletonCols={8}>
        <div className="card cr-results">
          <div className="table-wrap">
            <table className="data-table" ref={tableRef}>
              <thead>
                <tr>
                  <RowCheck
                    header
                    label="Select all on this page"
                    checked={pageState === "all"}
                    indeterminate={pageState === "some"}
                    onChange={() => sel.toggleMany(pageIds)}
                  />
                  <SortTh label="Change ID" sortKey="id" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Product" sortKey="product" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Product line" sortKey="productLine" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Change type" sortKey="changeType" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh onResizeStart={resize}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                      <RiskFilter value={form.risk ?? ""} onChange={(v) => setForm((f) => ({ ...f, risk: v }))} />
                      <button
                        type="button"
                        className={"dt-sort" + (sort.key === "risk" ? " active" : "")}
                        onClick={() => toggleSort("risk")}
                        aria-label="Sort by risk"
                        style={{ marginLeft: 2 }}
                      >
                        {sort.key !== "risk" ? <ChevronsUpDown size={13} className="dt-sort-icon" /> : sort.dir === "asc" ? <ArrowUp size={13} className="dt-sort-icon" /> : <ArrowDown size={13} className="dt-sort-icon" />}
                      </button>
                    </span>
                  </SortTh>
                  <SortTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Countries" sortKey="countries" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Owner" sortKey="owner" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Submitted" sortKey="submitted" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <th className="dt-actions-cell" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {paged.pageRows.map((row) => (
                  <tr
                    key={row.id}
                    className={"clickable" + (sel.selected.has(row.id) ? " dt-selected" : "")}
                    onClick={() => navigate(`/change-requests/${encodeURIComponent(row.id)}`)}
                  >
                    <RowCheck label={`Select ${row.id}`} checked={sel.selected.has(row.id)} onChange={() => sel.toggle(row.id)} />
                    <td className="mono">
                      {row.id}
                      {row.plmRef && <div className="muted-note" title="PLM change notice">{row.plmRef}</div>}
                    </td>
                    <td>
                      {row.product}
                      {row.model && <div style={{ fontSize: 11.5, color: "var(--ink-400)" }}>{row.model}</div>}
                    </td>
                    <td>{row.productLine || "—"}</td>
                    <td>{row.changeType}</td>
                    <td><RiskPill level={row.risk} /></td>
                    <td><StatusPill status={row.status} /></td>
                    <td>
                      <div className="country-chips">
                        {row.countries.map((c) => (
                          <span
                            key={c.country}
                            className={`country-chip pill-${impactColor[c.impact] ?? "gray"}`}
                            title={`${c.country}: ${c.impact} · ${c.status}`}
                          >
                            {c.country}
                          </span>
                        ))}
                        {row.countries.length === 0 && "—"}
                      </div>
                    </td>
                    <td>{row.owner || "—"}</td>
                    <td>{formatDate(row.submitted)}</td>
                    <RowActions
                      actions={[
                        { label: "Open", icon: ArrowRight, onClick: () => navigate(`/change-requests/${encodeURIComponent(row.id)}`) },
                        { label: "Open in new tab", icon: ExternalLink, onClick: () => window.open(`/change-requests/${encodeURIComponent(row.id)}`, "_blank", "noopener") },
                        { label: "Export as CSV", icon: Download, onClick: () => exportRows([row]) },
                        { label: "Archive", icon: Archive, danger: true, onClick: () => archive([row.id]) },
                      ]}
                    />
                  </tr>
                ))}
                {data && data.results.length === 0 && (
                  <tr>
                    <td colSpan={11} style={{ padding: 0 }}>
                      {Object.values(form).some(Boolean) ? (
                        <EmptyState
                          inline
                          icon={SearchX}
                          title="No change requests match these filters"
                          hint="Try a wider date range or fewer filters."
                          action={{ label: "Clear filters", icon: X, onClick: () => setForm(EMPTY) }}
                        />
                      ) : (
                        <EmptyState
                          inline
                          icon={GitPullRequest}
                          title="No change requests yet"
                          hint="Describe a product change and the AI assesses its regulatory impact."
                          action={{ label: "New change request", icon: Plus, onClick: () => navigate("/change-requests/new") }}
                        />
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager
            paged={paged}
            noun="change requests"
            note={data && data.total > data.results.length ? `latest ${data.results.length} of ${data.total} loaded — narrow the filters to see older ones` : undefined}
          />
          <div className="legend-row" style={{ marginTop: 10 }}>
            {Object.entries(impactColor).map(([label, color]) => (
              <span key={label} className="legend-item">
                <span className={`country-chip pill-${color}`} style={{ minWidth: 12, padding: "0 4px" }}>&nbsp;</span> {label}
              </span>
            ))}
          </div>
        </div>
      </LoadState>

      <BulkBar
        count={sel.count}
        noun={`change request${sel.count === 1 ? "" : "s"} selected`}
        onClear={sel.clear}
        actions={[
          { label: "Export CSV", icon: Download, onClick: () => exportRows(results.filter((r) => sel.selected.has(r.id))) },
          { label: "Archive", icon: Archive, danger: true, onClick: () => archive([...sel.selected]) },
        ]}
      />
    </div>
  );
}