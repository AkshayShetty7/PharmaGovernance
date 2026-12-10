/**
 * Small toolkit for list tables (Change Requests, Records, Saved responses):
 *   - <SortTh>               sortable heading with ▲ / ▼ arrows + resize handle (useSort, useColumnResize)
 *   - <Pager>                pagination with "Showing 1–25 of 140" (usePaged)
 *   - <RowCheck>, <BulkBar>  select rows → floating "3 selected · Export · …" bar (useSelection)
 *   - <FilterChips>          active filters as removable chips
 *   - <RowActions>           icon buttons that appear when a row is hovered
 * Hooks and the CSV export live in tableHooks.ts.
 * Styles: "Table toolkit" block in App.css.
 */
import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, X, type LucideIcon } from "lucide-react";
import Select from "../Select";
import { PAGE_SIZES, type SortState, type usePaged } from "./tableHooks";

// ---------------------------------------------------------------- sorting

/** Column heading: click to sort (when `sortKey` is set) and drag the right edge to resize. */
export function SortTh<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  onResizeStart,
  className,
  children,
}: {
  label?: ReactNode;
  sortKey?: K;
  sort?: SortState<K>;
  onSort?: (key: K) => void;
  /** From useColumnResize; omit for a fixed column. */
  onResizeStart?: (e: ReactMouseEvent<HTMLElement>) => void;
  className?: string;
  /** Custom heading content (e.g. a filter button) instead of a sortable label. */
  children?: ReactNode;
}) {
  const active = !!sortKey && sort?.key === sortKey;
  const Arrow = !active ? ChevronsUpDown : sort!.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th className={"dt-th" + (className ? ` ${className}` : "")} aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}>
      {children ??
        (sortKey && onSort ? (
          <button type="button" className={"dt-sort" + (active ? " active" : "")} onClick={() => onSort(sortKey)}>
            {label}
            <Arrow size={13} className="dt-sort-icon" />
          </button>
        ) : (
          label
        ))}
      {onResizeStart && (
        <span
          className="dt-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize column"
          onMouseDown={onResizeStart}
          onClick={(e) => e.stopPropagation()}
        />
      )}
    </th>
  );
}

// ---------------------------------------------------------------- pagination

/** Compact page numbers: 1 … 4 5 6 … 12 */
function pageList(page: number, count: number): (number | "…")[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const out: (number | "…")[] = [1];
  const lo = Math.max(2, page - 1);
  const hi = Math.min(count - 1, page + 1);
  if (lo > 2) out.push("…");
  for (let i = lo; i <= hi; i++) out.push(i);
  if (hi < count - 1) out.push("…");
  out.push(count);
  return out;
}

export function Pager({
  paged,
  noun = "rows",
  note,
}: {
  paged: ReturnType<typeof usePaged<unknown>>;
  noun?: string;
  /** Extra text after the count, e.g. "latest 200 loaded". */
  note?: ReactNode;
}) {
  const { page, setPage, size, setSize, total, pageCount, from, to } = paged;
  if (!total) return null;
  return (
    <div className="dt-pager">
      <span className="dt-pager-count">
        Showing <b>{from}–{to}</b> of <b>{total}</b> {noun}
        {note ? <span className="dt-pager-note"> · {note}</span> : null}
      </span>
      <div className="dt-pager-right">
        <span className="dt-pager-size">
          Rows per page
          <Select className="inline-select" value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Rows per page">
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </span>
        {pageCount > 1 && (
          <nav className="dt-pages" aria-label="Pages">
            <button type="button" className="dt-page" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">
              <ChevronLeft size={15} />
            </button>
            {pageList(page, pageCount).map((p, i) =>
              p === "…" ? (
                <span key={`gap${i}`} className="dt-page-gap">
                  …
                </span>
              ) : (
                <button key={p} type="button" className={"dt-page" + (p === page ? " active" : "")} aria-current={p === page ? "page" : undefined} onClick={() => setPage(p)}>
                  {p}
                </button>
              ),
            )}
            <button type="button" className="dt-page" disabled={page >= pageCount} onClick={() => setPage(page + 1)} aria-label="Next page">
              <ChevronRight size={15} />
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- selection + bulk bar

/** Checkbox cell; clicks don't open the row. */
export function RowCheck({ checked, indeterminate, onChange, label, header }: { checked: boolean; indeterminate?: boolean; onChange: () => void; label: string; header?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  const input = (
    <input ref={ref} type="checkbox" className="dt-check" checked={checked} onChange={onChange} aria-label={label} onClick={(e) => e.stopPropagation()} />
  );
  return header ? (
    <th className="dt-check-cell">{input}</th>
  ) : (
    <td className="dt-check-cell" onClick={(e) => e.stopPropagation()}>
      {input}
    </td>
  );
}

export interface BulkAction {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Tooltip, e.g. why an action is disabled. */
  title?: string;
}

/** Floating bar at the bottom while rows are selected. */
export function BulkBar({ count, noun = "selected", actions, onClear }: { count: number; noun?: string; actions: BulkAction[]; onClear: () => void }) {
  if (!count) return null;
  return (
    <div className="dt-bulkbar" role="toolbar" aria-label="Bulk actions">
      <span className="dt-bulk-count">
        <b>{count}</b> {noun}
      </span>
      <span className="dt-bulk-sep" />
      {actions.map((a) => {
        const Icon = a.icon;
        return (
          <button key={a.label} type="button" className={"dt-bulk-btn" + (a.danger ? " danger" : "")} onClick={a.onClick} disabled={a.disabled} title={a.title}>
            {Icon && <Icon size={15} />} {a.label}
          </button>
        );
      })}
      <span className="dt-bulk-sep" />
      <button type="button" className="dt-bulk-close" onClick={onClear} aria-label="Clear selection" title="Clear selection">
        <X size={16} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- filter chips

export interface FilterChip {
  key: string;
  label: string;
  value: ReactNode;
  onRemove: () => void;
}

/** Active filters as chips ("Policy: EU MDR ✕"); hidden when nothing is filtered. */
export function FilterChips({ chips, onClearAll }: { chips: FilterChip[]; onClearAll?: () => void }) {
  if (!chips.length) return null;
  return (
    <div className="dt-chips" aria-label="Active filters">
      <span className="dt-chips-label">Filters:</span>
      {chips.map((c) => (
        <span key={c.key} className="dt-chip">
          <span className="dt-chip-key">{c.label}:</span> {c.value}
          <button type="button" onClick={c.onRemove} aria-label={`Remove filter ${c.label}`}>
            <X size={13} />
          </button>
        </span>
      ))}
      {onClearAll && chips.length > 1 && (
        <button type="button" className="dt-chips-clear" onClick={onClearAll}>
          Clear all
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- row actions

export interface RowAction {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Shown instead of `label` as the tooltip when disabled. */
  disabledReason?: string;
}

/** Icon buttons shown when the row is hovered or focused. */
export function RowActions({ actions }: { actions: RowAction[] }) {
  return (
    <td className="dt-actions-cell" onClick={(e) => e.stopPropagation()}>
      <div className="dt-actions">
        {actions.map((a) => {
          const Icon = a.icon;
          return (
            <button
              key={a.label}
              type="button"
              className={"dt-action" + (a.danger ? " danger" : "")}
              onClick={a.onClick}
              disabled={a.disabled}
              aria-label={a.label}
              data-label={a.disabled && a.disabledReason ? a.disabledReason : a.label}
            >
              <Icon size={15} />
            </button>
          );
        })}
      </div>
    </td>
  );
}

