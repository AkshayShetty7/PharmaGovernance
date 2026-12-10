import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { downloadDocx, downloadPdf, openPdfInNewTab } from "./exportResponse";
import { ArrowRight, Download, ExternalLink, FileDown, FileText, ListFilter, MessageSquareReply, Search, SearchX, Trash2, Upload, X } from "lucide-react";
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
import { clockColor, regulatorQueryApi, type RegulatorQuery } from "../../api/regulatorQueries";
import { formatDate, formatDateTime } from "../../utils/formatDate";
import "../compliance/compliance.css";
import "./regulatorQueries.css";

const when = (r: RegulatorQuery) => (r.status === "Saved" ? r.savedAt : r.updatedAt);

/** Separate screen: every saved Regulator Query (or all, including drafts). */
export default function RegulatorQueryRecords() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const showDrafts = params.get("view") === "all";
  const list = useApi(() => regulatorQueryApi.list(!showDrafts), [showDrafts]);
  const [q, setQ] = useState("");

  const setView = (all: boolean) => {
    const next = new URLSearchParams(params);
    if (all) next.set("view", "all");
    else next.delete("view");
    setParams(next, { replace: true });
  };

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (list.data ?? []).filter(
      (r) =>
        !t ||
        r.productName.toLowerCase().includes(t) ||
        r.displayId.toLowerCase().includes(t) ||
        r.title.toLowerCase().includes(t) ||
        (r.regulatorReference ?? "").toLowerCase().includes(t) ||
        (r.savedBy ?? "").toLowerCase().includes(t),
    );
  }, [list.data, q]);

  // --- table: sort, resize, select, page ---
  const { sorted, sort, toggle: toggleSort } = useSort(rows, {
    id: (r) => r.displayId,
    device: (r) => r.productName,
    regulator: (r) => r.authority,
    reference: (r) => r.regulatorReference,
    questions: (r) => (r.counts.questions ? r.counts.answered / r.counts.questions : 0),
    due: (r) => (r.mode === "respond" ? r.dueOn : null),
    status: (r) => r.status,
    by: (r) => r.savedBy,
    updated: (r) => when(r),
  });
  const paged = usePaged(sorted, [q, showDrafts]);
  const tableRef = useRef<HTMLTableElement>(null);
  const resize = useColumnResize(tableRef);
  const sel = useSelection(rows.map((r) => r.id));
  const pageIds = paged.pageRows.map((r) => r.id);
  const pageState = sel.state(pageIds);
  const selectedRows = rows.filter((r) => sel.selected.has(r.id));
  const selectedDrafts = selectedRows.filter((r) => r.status !== "Saved");

  const exportRows = (items: RegulatorQuery[]) =>
    downloadCsv(
      csvName("regulatory-responses"),
      ["ID", "Device", "Regulator", "Reference", "Questions", "Answered", "Need review", "Due", "Status", "Saved by", "Updated"],
      items.map((r) => [
        r.displayId,
        r.productName,
        r.authority,
        r.regulatorReference,
        r.counts.questions,
        r.counts.answered,
        r.counts.needsReview,
        r.mode === "respond" && r.dueOn ? formatDate(r.dueOn) : "",
        r.status,
        r.savedBy,
        formatDateTime(when(r)),
      ]),
    );

  const exportDoc = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      toast.error("Couldn't create the document", e instanceof Error ? e.message : "Try again in a moment.");
    }
  };

  /** Only drafts can be deleted — saved responses are read-only records. */
  const remove = async (items: RegulatorQuery[]) => {
    if (!items.length) return;
    const one = items.length === 1;
    const ok = await confirmDialog({
      title: one ? `Delete ${items[0].displayId}?` : `Delete ${items.length} draft responses?`,
      message: "The drafts and their answers will be deleted. Saved responses are never deleted.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    let failed = 0;
    for (const r of items) {
      try {
        await regulatorQueryApi.remove(r.id);
      } catch {
        failed++;
      }
    }
    const done = items.length - failed;
    if (done) toast.success(one && !failed ? `${items[0].displayId} deleted` : `${done} draft response${done === 1 ? "" : "s"} deleted`);
    if (failed) toast.error(`Couldn't delete ${failed} response${failed === 1 ? "" : "s"}`, "Try again in a moment.");
    sel.clear();
    list.reload();
  };

  const chips: FilterChip[] = [
    q.trim() && { key: "q", label: "Search", value: `“${q.trim()}”`, onRemove: () => setQ("") },
    showDrafts && { key: "view", label: "Showing", value: "All (incl. drafts)", onRemove: () => setView(false) },
  ].filter(Boolean) as FilterChip[];

  return (
    <div className="records-page">
      <PageHeader
        breadcrumb="Regulatory Responses / Saved responses"
        title="Saved responses"
        subtitle="Regulator questions and their answers, with who saved them — or every record including drafts."
        action={
          <div className="topbar-actions">
            <div className="search-box" style={{ width: 340 }}>
              <Search />
              <input
                type="text"
                value={q}
                placeholder="Search device, reference, ID or name…"
                onChange={(e) => setQ(e.target.value)}
                aria-label="Search responses"
              />
            </div>
            {/* Saved only / All (incl. drafts) */}
            <Select
              aria-label="Responses"
              icon={ListFilter}
              className="header-select"
              style={{ minWidth: 200 }}
              value={showDrafts ? "all" : "saved"}
              onChange={(e) => setView(e.target.value === "all")}
            >
              <option value="saved">Saved only</option>
              <option value="all">All (incl. drafts)</option>
            </Select>
          </div>
        }
      />
      <FilterChips
        chips={chips}
        onClearAll={() => {
          setQ("");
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
          skeletonCols={8}
          empty={list.data && list.data.length === 0 ? (showDrafts ? "No regulatory responses yet" : "No saved responses yet") : undefined}
          emptyHint={
            showDrafts
              ? "Upload a regulator's questions for a device to draft answers from its documents."
              : "Save a response to see it here — or switch to “All” to include drafts."
          }
          emptyIcon={MessageSquareReply}
          emptyAction={{ label: "Upload questions", icon: Upload, onClick: () => navigate("/regulator-queries") }}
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
                  <SortTh label="ID" sortKey="id" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Device" sortKey="device" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Regulator" sortKey="regulator" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Reference" sortKey="reference" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Questions" sortKey="questions" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Due" sortKey="due" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Saved by" sortKey="by" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <SortTh label="Updated" sortKey="updated" sort={sort} onSort={toggleSort} onResizeStart={resize} />
                  <th className="dt-actions-cell">Action</th>
                </tr>
              </thead>
              <tbody>
                {paged.pageRows.map((r) => {
                  const url = `/regulator-queries/${r.id}`;
                  const saved = r.status === "Saved";
                  return (
                    <tr key={r.id} className={"clickable" + (sel.selected.has(r.id) ? " dt-selected" : "")} onClick={() => navigate(url)}>
                      <RowCheck label={`Select ${r.displayId}`} checked={sel.selected.has(r.id)} onChange={() => sel.toggle(r.id)} />
                      <td style={{ fontWeight: 600, color: "var(--ink-900)", whiteSpace: "nowrap" }}>{r.displayId}</td>
                      <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{r.productName}</td>
                      <td>{r.authority}</td>
                      <td>{r.regulatorReference ?? "—"}</td>
                      <td>
                        {r.counts.answered}/{r.counts.questions} answered
                        {r.counts.needsReview > 0 && <div style={{ fontSize: 12, color: "var(--amber-600)" }}>{r.counts.needsReview} need review</div>}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {r.mode === "respond" && r.dueOn ? (
                          <>
                            {formatDate(r.dueOn)} {r.status === "Draft" && <Pill color={clockColor[r.clock.status]}>{r.clock.status}</Pill>}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <Pill color={saved ? "green" : "gray"}>{r.status}</Pill>
                      </td>
                      <td>{r.savedBy ?? <span style={{ color: "var(--ink-400)" }}>—</span>}</td>
                      <td>{formatDateTime(when(r))}</td>
                      <RowActions
                        actions={[
                          { label: "Open", icon: ArrowRight, onClick: () => navigate(url) },
                          { label: "Open PDF in new tab", icon: ExternalLink, onClick: () => exportDoc(() => openPdfInNewTab(r.id)) },
                          { label: "Download PDF", icon: FileDown, onClick: () => exportDoc(() => downloadPdf(r.id)) },
                          { label: "Download Word", icon: FileText, onClick: () => exportDoc(() => downloadDocx(r.id)) },
                          {
                            label: "Delete draft",
                            icon: Trash2,
                            danger: true,
                            disabled: saved,
                            disabledReason: "Saved responses can't be deleted",
                            onClick: () => remove([r]),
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
                        hint="Try another name, or clear the search."
                        action={{ label: "Clear search", icon: X, onClick: () => setQ("") }}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager paged={paged} noun={showDrafts ? "responses" : "saved responses"} />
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
            title: selectedDrafts.length === 0 ? "Only drafts can be deleted — saved responses are kept" : undefined,
            onClick: () => remove(selectedDrafts),
          },
        ]}
      />
    </div>
  );
}
