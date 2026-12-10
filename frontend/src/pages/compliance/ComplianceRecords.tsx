import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Download, ExternalLink, ListFilter, Plus, Search, SearchX, ShieldCheck, Trash2, X } from "lucide-react";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
import LoadState from "../../components/LoadState";
import Select from "../../components/Select";
import { Pill } from "../../components/Pill";
import { confirmDialog } from "../../components/ConfirmDialog";
import { useToast } from "../../components/Toast";
import { BulkBar, FilterChips, Pager, RowActions, RowCheck, SortTh, type FilterChip } from "../../components/table/DataTable";
import { csvName, downloadCsv, useColumnResize, usePaged, useSelection, useSort } from "../../components/table/tableHooks";
import { useApi } from "../../api/useApi";
import { complianceApi, overallColor, POLICY_SHORT } from "../../api/compliance";
import { formatDateTime } from "../../utils/formatDate";
import "./compliance.css";

type Policy = "" | "US-FDA" | "EU-MDR";

/**
 * Every Compliance Validation run in one place: saved reports (default) or all runs
 * including drafts. Replaces the former separate "Compliance reports" run list.
 */
export default function ComplianceRecords() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const highlight = params.get("saved"); // id of the report just saved
  const showDrafts = params.get("view") === "all";
  const list = useApi(() => complianceApi.allValidations(!showDrafts), [showDrafts]);
  const [q, setQ] = useState("");
  const [policy, setPolicy] = useState<Policy>("");

  const setView = (all: boolean) => {
    const next = new URLSearchParams(params);
    if (all) next.set("view", "all");
    else next.delete("view");
    setParams(next, { replace: true });
  };

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (list.data ?? []).filter(
      (v) =>
        (!policy || v.policy === policy) &&
        (!t || v.productName.toLowerCase().includes(t) || (v.savedBy ?? "").toLowerCase().includes(t)),
    );
  }, [list.data, q, policy]);
  type Row = (typeof rows)[number];

  const gaps = (v: Row) => (v.summary.notMet ?? 0) + (v.summary.partial ?? 0);
  const when = (v: Row) => (v.status === "Saved" ? v.savedAt : v.createdAt);

  // --- table: sort, resize, select, page ---
  const { sorted, sort, toggle: toggleSort } = useSort(rows, {
    product: (v) => v.productName,
    policy: (v) => POLICY_SHORT[v.policy] ?? v.policy,
    deviceClass: (v) => v.deviceClass,
    type: (v) => v.purpose,
    result: (v) => v.overallStatus,
    gaps: (v) => gaps(v),
    missing: (v) => v.summary.missingFiles ?? 0,
    by: (v) => (v.status === "Saved" ? v.savedBy : ""),
    date: (v) => when(v),
  });
  const paged = usePaged(sorted, [q, policy, showDrafts]);
  const tableRef = useRef<HTMLTableElement>(null);
  const resize = useColumnResize(tableRef);
  const sel = useSelection(rows.map((v) => v.id));
  const pageIds = paged.pageRows.map((v) => v.id);
  const pageState = sel.state(pageIds);
  const selectedRows = rows.filter((v) => sel.selected.has(v.id));
  const selectedDrafts = selectedRows.filter((v) => v.status !== "Saved");

  const exportRows = (items: Row[]) =>
    downloadCsv(
      csvName("compliance-records"),
      ["Product", "Policy", "Class", "Type", "Result", "Gaps", "Missing files", "Status", "Submitted by", "Run / saved on"],
      items.map((v) => [
        v.productName,
        POLICY_SHORT[v.policy] ?? v.policy,
        v.deviceClass,
        v.purpose === "renewal-reassessment" ? "Renewal reassessment" : "Validation",
        v.overallStatus,
        gaps(v),
        v.summary.missingFiles ?? 0,
        v.status,
        v.status === "Saved" ? v.savedBy : "",
        formatDateTime(when(v)),
      ]),
    );

  /** Only drafts can be deleted — saved reports are kept for the audit trail. */
  const discard = async (ids: string[]) => {
    if (!ids.length) return;
    const one = ids.length === 1;
    const ok = await confirmDialog({
      title: one ? "Delete this draft run?" : `Delete ${ids.length} draft runs?`,
      message: "The validation results will be deleted. Saved reports are never deleted.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    let failed = 0;
    for (const id of ids) {
      try {
        await complianceApi.discard(id);
      } catch {
        failed++;
      }
    }
    const done = ids.length - failed;
    if (done) toast.success(`${done} draft run${done === 1 ? "" : "s"} deleted`);
    if (failed) toast.error(`Couldn't delete ${failed} run${failed === 1 ? "" : "s"}`, "Try again in a moment.");
    sel.clear();
    list.reload();
  };

  const chips: FilterChip[] = [
    q.trim() && { key: "q", label: "Search", value: `“${q.trim()}”`, onRemove: () => setQ("") },
    policy && { key: "policy", label: "Policy", value: POLICY_SHORT[policy] ?? policy, onRemove: () => setPolicy("") },
    showDrafts && { key: "view", label: "Showing", value: "All runs (incl. drafts)", onRemove: () => setView(false) },
  ].filter(Boolean) as FilterChip[];

  return (
    <div className="records-page">
      <PageHeader
        breadcrumb="Compliance Validation / Records"
        title="Records"
        subtitle="Compliance Validation runs: saved reports with who submitted them, or every run including drafts."
        action={
          <div className="topbar-actions">
            <div className="search-box" style={{ width: 300 }}>
              <Search />
              <input
                type="text"
                value={q}
                placeholder="Search product or name…"
                onChange={(e) => setQ(e.target.value)}
                aria-label="Search records"
              />
            </div>
            {/* Saved only / All runs */}
            <Select
              aria-label="Runs"
              icon={ListFilter}
              className="header-select"
              style={{ minWidth: 220 }}
              value={showDrafts ? "all" : "saved"}
              onChange={(e) => setView(e.target.value === "all")}
            >
              <option value="saved">Saved only</option>
              <option value="all">All runs (incl. drafts)</option>
            </Select>
            {/* US FDA / EU MDR */}
            <Select
              aria-label="Policy"
              icon={ShieldCheck}
              className="header-select"
              style={{ minWidth: 170 }}
              value={policy}
              onChange={(e) => setPolicy(e.target.value as Policy)}
            >
              <option value="">All policies</option>
              <option value="US-FDA">US FDA</option>
              <option value="EU-MDR">EU MDR</option>
            </Select>
          </div>
        }
      />
      <FilterChips
        chips={chips}
        onClearAll={() => {
          setQ("");
          setPolicy("");
          setView(false);
        }}
      />
      <div className="card records-card">
        <LoadState
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          inline
          skeleton="table"
          skeletonCols={7}
          empty={list.data && list.data.length === 0 ? (showDrafts ? "No validations yet" : "No saved reports yet") : undefined}
          emptyHint={
            showDrafts
              ? "Run a Compliance Validation to check a product against US FDA or EU MDR."
              : "Save a validation report to see it here — or switch to “All runs” to include drafts."
          }
          emptyIcon={ShieldCheck}
          emptyAction={{ label: "New validation", icon: Plus, onClick: () => navigate("/compliance") }}
        >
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
                  <SortTh label="Product" sortKey="product" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Policy checked" sortKey="policy" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Class" sortKey="deviceClass" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Type" sortKey="type" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Result" sortKey="result" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Gaps" sortKey="gaps" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Missing files" sortKey="missing" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Submitted by" sortKey="by" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Run / saved on" sortKey="date" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <th className="dt-actions-cell" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {paged.pageRows.map((v) => {
                  const url = `/compliance/validations/${v.id}`;
                  const saved = v.status === "Saved";
                  return (
                    <tr
                      key={v.id}
                      className={"clickable" + (sel.selected.has(v.id) ? " dt-selected" : "")}
                      style={{ background: v.id === highlight ? "var(--brand-light)" : undefined }}
                      onClick={() => navigate(url)}
                    >
                      <RowCheck label={`Select ${v.productName}`} checked={sel.selected.has(v.id)} onChange={() => sel.toggle(v.id)} />
                      <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{v.productName}</td>
                      <td>
                        <Pill color={v.policy === "EU-MDR" ? "purple" : "blue"}>{POLICY_SHORT[v.policy] ?? v.policy}</Pill>
                      </td>
                      <td>{v.deviceClass ?? "—"}</td>
                      <td>{v.purpose === "renewal-reassessment" ? "Renewal reassessment" : "Validation"}</td>
                      <td>
                        <Pill color={overallColor[v.overallStatus]}>{v.overallStatus}</Pill>
                      </td>
                      <td>{gaps(v)}</td>
                      <td>{v.summary.missingFiles ?? 0}</td>
                      <td>{saved ? v.savedBy : <span style={{ color: "var(--ink-400)" }}>Draft</span>}</td>
                      <td>{formatDateTime(when(v))}</td>
                      <RowActions
                        actions={[
                          { label: "Open report", icon: ArrowRight, onClick: () => navigate(url) },
                          { label: "Open in new tab", icon: ExternalLink, onClick: () => window.open(url, "_blank", "noopener") },
                          { label: "Export as CSV", icon: Download, onClick: () => exportRows([v]) },
                          {
                            label: "Delete draft",
                            icon: Trash2,
                            danger: true,
                            disabled: saved,
                            disabledReason: "Saved reports can't be deleted",
                            onClick: () => discard([v.id]),
                          },
                        ]}
                      />
                    </tr>
                  );
                })}
                {rows.length === 0 && (list.data?.length ?? 0) > 0 && (
                  <tr>
                    <td colSpan={11} style={{ padding: 0 }}>
                      <EmptyState
                        inline
                        icon={SearchX}
                        title="No records match this search / filter"
                        hint="Try another name or policy, or clear the filters."
                        action={{
                          label: "Clear filters",
                          icon: X,
                          onClick: () => {
                            setQ("");
                            setPolicy("");
                          },
                        }}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager paged={paged} noun={showDrafts ? "runs" : "saved reports"} />
        </LoadState>
      </div>

      <BulkBar
        count={sel.count}
        onClear={sel.clear}
        actions={[
          { label: "Export CSV", icon: Download, onClick: () => exportRows(selectedRows) },
          {
            label: selectedDrafts.length && selectedDrafts.length < selectedRows.length ? `Delete ${selectedDrafts.length} draft${selectedDrafts.length === 1 ? "" : "s"}` : "Delete drafts",
            icon: Trash2,
            danger: true,
            disabled: selectedDrafts.length === 0,
            title: selectedDrafts.length === 0 ? "Only drafts can be deleted — saved reports are kept" : undefined,
            onClick: () => discard(selectedDrafts.map((v) => v.id)),
          },
        ]}
      />
    </div>
  );
}
