/**
 * Hooks + helpers for list tables (see DataTable.tsx for the components):
 * sorting, column resizing, pagination, row selection and CSV export.
 */
import { useCallback, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from "react";

// ---------------------------------------------------------------- sorting

export type SortDir = "asc" | "desc";
export interface SortState<K extends string> {
  key: K | null;
  dir: SortDir;
}
type SortValue = string | number | null | undefined;

/** Sorts `rows` by the accessor of the active key. Clicking a heading cycles ascending → descending → off. */
export function useSort<T, K extends string>(rows: T[], accessors: Record<K, (row: T) => SortValue>, initial: SortState<K> = { key: null, dir: "asc" }) {
  const [sort, setSort] = useState<SortState<K>>(initial);
  const toggle = useCallback((key: K) => {
    setSort((s) => (s.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : { key: null, dir: "asc" }));
  }, []);
  const sorted = useMemo(() => {
    if (!sort.key) return rows;
    const get = accessors[sort.key];
    const mul = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      // Empty values always go last, whatever the direction.
      const xe = x === null || x === undefined || x === "";
      const ye = y === null || y === undefined || y === "";
      if (xe || ye) return xe === ye ? 0 : xe ? 1 : -1;
      if (typeof x === "number" && typeof y === "number") return (x - y) * mul;
      return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" }) * mul;
    });
    // accessors are defined inline by callers; the sort only depends on rows + sort state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  return { sorted, sort, toggle };
}

// ---------------------------------------------------------------- column resizing

/**
 * Resizable columns. On the first drag the current widths are measured and the table switches to a
 * fixed layout, so every column keeps its width and the dragged one can grow or shrink.
 * Double-clicking a handle returns the table to automatic widths.
 */
export function useColumnResize(tableRef: RefObject<HTMLTableElement | null>, minWidth = 56) {
  const widths = useRef<number[] | null>(null);

  const apply = useCallback(() => {
    const table = tableRef.current;
    const w = widths.current;
    if (!table || !w) return;
    const ths = Array.from(table.querySelectorAll<HTMLTableCellElement>(":scope > thead > tr > th"));
    ths.forEach((th, i) => {
      th.style.width = `${w[i]}px`;
    });
    table.style.tableLayout = "fixed";
    table.style.width = `${w.reduce((a, b) => a + b, 0)}px`;
    table.style.minWidth = "100%";
    table.classList.add("dt-resized");
  }, [tableRef]);

  const reset = useCallback(() => {
    const table = tableRef.current;
    widths.current = null;
    if (!table) return;
    table.querySelectorAll<HTMLTableCellElement>(":scope > thead > tr > th").forEach((th) => (th.style.width = ""));
    table.style.tableLayout = "";
    table.style.width = "";
    table.style.minWidth = "";
    table.classList.remove("dt-resized");
  }, [tableRef]);

  const start = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (e.detail === 2) {
        reset(); // double-click
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const table = tableRef.current;
      const th = (e.currentTarget as HTMLElement).closest("th");
      if (!table || !th) return;
      const ths = Array.from(table.querySelectorAll<HTMLTableCellElement>(":scope > thead > tr > th"));
      const index = ths.indexOf(th as HTMLTableCellElement);
      if (index < 0) return;
      if (!widths.current || widths.current.length !== ths.length) widths.current = ths.map((x) => x.getBoundingClientRect().width);
      apply();
      const startX = e.clientX;
      const startW = widths.current[index];
      document.body.classList.add("dt-resizing");
      const move = (ev: MouseEvent) => {
        if (!widths.current) return;
        widths.current[index] = Math.max(minWidth, startW + ev.clientX - startX);
        apply();
      };
      const up = () => {
        document.body.classList.remove("dt-resizing");
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [apply, reset, tableRef, minWidth],
  );

  return start;
}

// ---------------------------------------------------------------- pagination

export const PAGE_SIZES = [25, 50, 100];

/** Pages `rows`. Goes back to page 1 when `resetKey` changes (e.g. a new search or filter). */
export function usePaged<T>(rows: T[], resetKey: unknown, initialSize = 25) {
  const [page, setPage] = useState(1);
  const [size, setSizeState] = useState(initialSize);
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  // Back to page 1 when the filters change (state adjusted during render — no effect needed).
  const key = JSON.stringify(resetKey);
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setPage(1);
  }
  const current = Math.min(page, pageCount);
  const start = (current - 1) * size;
  const pageRows = useMemo(() => rows.slice(start, start + size), [rows, start, size]);
  const setSize = (n: number) => {
    setSizeState(n);
    setPage(1);
  };
  return { page: current, setPage, size, setSize, total, pageCount, from: total ? start + 1 : 0, to: Math.min(total, start + size), pageRows };
}

// ---------------------------------------------------------------- selection

/** Row selection by id. Ids that disappear from `available` (filtered out, deleted) are dropped. */
export function useSelection(available: string[]) {
  const [picked, setSelected] = useState<Set<string>>(new Set());
  // Only ids still in the list count as selected.
  const availKey = available.join("|");
  const selected = useMemo(() => {
    const keep = new Set(availKey ? availKey.split("|") : []);
    return new Set([...picked].filter((id) => keep.has(id)));
  }, [picked, availKey]);
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  /** Header checkbox: selects / clears the given ids (the visible page). */
  const toggleMany = (ids: string[]) =>
    setSelected((s) => {
      const all = ids.length > 0 && ids.every((id) => s.has(id));
      const n = new Set(s);
      ids.forEach((id) => (all ? n.delete(id) : n.add(id)));
      return n;
    });
  const clear = () => setSelected(new Set());
  const state = (ids: string[]): "all" | "some" | "none" => {
    const hits = ids.filter((id) => selected.has(id)).length;
    return hits === 0 ? "none" : hits === ids.length ? "all" : "some";
  };
  return { selected, toggle, toggleMany, clear, state, count: selected.size };
}

// ---------------------------------------------------------------- CSV export

/** Downloads rows as a CSV file (UTF-8 with BOM so Excel shows accents and dashes correctly). */
export function downloadCsv(fileName: string, headers: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "change-requests-2026-10-31.csv" */
export const csvName = (base: string) => `${base}-${new Date().toISOString().slice(0, 10)}.csv`;
