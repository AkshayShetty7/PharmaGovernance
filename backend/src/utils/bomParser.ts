import path from "node:path";
import ExcelJS from "exceljs";
import { ValidationError } from "./errors.js";

/**
 * Parses a BOM spreadsheet (.xlsx or .csv) exported from any PLM/ERP.
 * Column headers vary between systems, so we match them against common
 * synonyms; anything unrecognised is kept in `extra` rather than dropped.
 */

export interface BomItem {
  lineNo: number;
  partNumber: string | null;
  description: string | null;
  manufacturer: string | null;
  supplier: string | null;
  material: string | null;
  quantity: string | null;
  unit: string | null;
  rohs: string | null;
  reach: string | null;
  extra: Record<string, string>;
}

type Field = Exclude<keyof BomItem, "lineNo" | "extra">;

const MAX_ROWS = 5000;
const HEADER_SCAN_ROWS = 15;

const SYNONYMS: Record<Field, RegExp> = {
  partNumber: /^(part|item|component|material|article)\s*(no\.?|number|#|id|code)$|^p\/?n$|^mpn$|^sku$/i,
  description: /^(description|part name|component( name)?|item( description| name)?|name|designation)$/i,
  manufacturer: /^(manufacturer|mfr\.?|mfg\.?|make|oem)( name)?$/i,
  supplier: /^(supplier|vendor|source)( name)?$/i,
  material: /^(material|materials|composition|substance)$/i,
  quantity: /^(qty\.?|quantity|count)$/i,
  unit: /^(uom|unit|units|unit of measure)$/i,
  rohs: /^rohs( status| compliant| compliance)?$/i,
  reach: /^reach( status| compliant| compliance| svhc)?$/i,
};

function matchField(header: string): Field | null {
  const h = header.trim();
  for (const [field, re] of Object.entries(SYNONYMS) as [Field, RegExp][]) {
    if (re.test(h)) return field;
  }
  return null;
}

/** Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, CRLF). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function xlsxRows(buf: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  // Use the sheet with the most rows — BOM exports sometimes have a cover sheet first.
  const sheet = [...wb.worksheets].sort((a, b) => b.actualRowCount - a.actualRowCount)[0];
  if (!sheet) return [];
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (r) => {
    const cells: string[] = [];
    r.eachCell({ includeEmpty: true }, (c, col) => {
      cells[col - 1] = (c.text ?? "").trim();
    });
    rows.push(Array.from(cells, (c) => c ?? ""));
  });
  return rows;
}

export async function parseBomFile(file: { originalname: string; buffer: Buffer }): Promise<BomItem[]> {
  const ext = path.extname(file.originalname).toLowerCase();
  let rows: string[][];
  try {
    if (ext === ".xlsx") rows = await xlsxRows(file.buffer);
    else if (ext === ".csv") rows = parseCsv(file.buffer.toString("utf8").replace(/^﻿/, ""));
    else throw new ValidationError("BOM must be an .xlsx or .csv file.");
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError(`"${file.originalname}": could not read the spreadsheet.`);
  }

  // Find the header row: the first row (within the top few) with 2+ recognised columns.
  let headerIdx = -1;
  let mapping: (Field | null)[] = [];
  for (let i = 0; i < Math.min(rows.length, HEADER_SCAN_ROWS); i++) {
    const m = rows[i].map((h) => matchField(h ?? ""));
    if (m.filter(Boolean).length >= 2) {
      headerIdx = i;
      mapping = m;
      break;
    }
  }
  if (headerIdx === -1 || !mapping.some((f) => f === "partNumber" || f === "description")) {
    throw new ValidationError(
      "Couldn't find a header row with at least a part number or description column " +
        "(e.g. 'Part Number', 'Description', 'Supplier', 'Qty')."
    );
  }
  const headers = rows[headerIdx];

  const items: BomItem[] = [];
  for (const r of rows.slice(headerIdx + 1)) {
    if (items.length >= MAX_ROWS) break;
    if (r.every((c) => !c?.trim())) continue;
    const item: BomItem = {
      lineNo: items.length + 1,
      partNumber: null,
      description: null,
      manufacturer: null,
      supplier: null,
      material: null,
      quantity: null,
      unit: null,
      rohs: null,
      reach: null,
      extra: {},
    };
    r.forEach((value, col) => {
      const v = (value ?? "").trim();
      if (!v) return;
      const field = mapping[col];
      if (field) item[field] = v;
      else if (headers[col]?.trim()) item.extra[headers[col].trim()] = v;
    });
    items.push(item);
  }
  if (items.length === 0) throw new ValidationError("The BOM has a header row but no line items.");
  return items;
}
