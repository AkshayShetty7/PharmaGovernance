/**
 * Document review tracking.
 *
 * Documents don't expire; they are reviewed. For each product document this works out:
 *  - review cycle:  recorded on the document (migration 018)
 *                   > stated in the document text ("reviewed quarterly", "requalification annually")
 *                   > default for the document type (app setting 'documents.reviewPolicy')
 *  - last review:   recorded in the application ('manual')
 *                   > a review date stated in the document text ("... reviewed ... on 2025-11-04")
 *                   > demo data ('assumed', seedDocumentReviewDemo.ts)
 *  - standards:     editions / amendments cited in the text that are older than the reference
 *                   list below → "Review needed". Demo reference list — Regulatory Affairs
 *                   must verify against the FDA Recognized Consensus Standards database.
 *
 * Nothing here is an AI judgement: it is dates, cycles and pattern matches on the stored text.
 */
import {
  documentReviewText,
  listDocumentsForProducts,
  type DocumentReviewCycle,
  type ProductDocument,
} from "../repository/productDossierRepository.js";
import { getSetting } from "../repository/settingsRepository.js";
import { STANDARD_REFS, STANDARDS_DISCLAIMER } from "../compliance/rules.js";

export type DocumentReviewStatus =
  | "Overdue"
  | "Review needed"
  | "Due soon"
  | "Current"
  | "Review on change"
  | "No review date";

export interface StandardsIssue {
  standard: string;
  cited: string;
  expected: string;
}

export interface DocumentReviewRow {
  id: string;
  productId: string;
  docType: string;
  fileName: string;
  uploadedOn: string;
  cycle: DocumentReviewCycle;
  /** Where the cycle came from. */
  cycleSource: "recorded" | "document" | "default";
  cycleEvidence: string | null;
  lastReviewedOn: string | null;
  /** Where the last review date came from. */
  lastReviewedSource: "manual" | "document" | "assumed" | null;
  lastReviewedEvidence: string | null;
  dueOn: string | null;
  daysToDue: number | null;
  status: DocumentReviewStatus;
  standardsIssues: StandardsIssue[];
  note: string | null;
}

// ---------- Policy ----------

export const REVIEW_POLICY_KEY = "documents.reviewPolicy";

/**
 * Default review cycle per document type. Typical industry practice, not a regulatory
 * requirement — Regulatory Affairs can override it in app_settings ('documents.reviewPolicy').
 * Types not listed are reviewed on change (design, material, software, intended-use change).
 */
const DEFAULT_CYCLES: Record<string, DocumentReviewCycle> = {
  Labeling: "Annual",
  "Instructions for use (IFU)": "Annual",
  "Quality management system (QMS) procedures": "Annual",
  "Risk management file": "Annual",
  "Cybersecurity documentation": "Annual",
  "Sterilization validation": "Annual",
  "Post-market surveillance plan": "Annual",
  "PSUR / PMS report": "Annual",
  "PMCF plan / report": "Annual",
  "Summary of safety and clinical performance (SSCP)": "Annual",
};

/** Days before the due date at which a review is "Due soon". */
const DUE_SOON_DAYS: Record<DocumentReviewCycle, number> = {
  Quarterly: 30,
  Annual: 90,
  Biennial: 90,
  "On change": 0,
};
const CYCLE_MONTHS: Record<DocumentReviewCycle, number> = {
  Quarterly: 3,
  Annual: 12,
  Biennial: 24,
  "On change": 0,
};
const CYCLES = Object.keys(CYCLE_MONTHS) as DocumentReviewCycle[];

async function reviewPolicy(): Promise<Record<string, DocumentReviewCycle>> {
  const raw = await getSetting<{ cycles?: Record<string, string> } | null>(REVIEW_POLICY_KEY, null).catch(() => null);
  const out = { ...DEFAULT_CYCLES };
  for (const [type, cycle] of Object.entries(raw?.cycles ?? {}))
    if ((CYCLES as string[]).includes(cycle)) out[type] = cycle as DocumentReviewCycle;
  return out;
}

// ---------- Standards (edition + amendment) ----------

/**
 * Amendments the reference list expects with a given base edition. Demo list (same
 * caveat as STANDARD_REFS): verify against the FDA Recognized Consensus Standards database.
 */
const AMENDMENT_REFS: { label: string; base: string; year: number; amd: number; amdYear: number; expected: string }[] = [
  { label: "IEC 60601-1", base: "IEC\\s*60601-1", year: 2005, amd: 2, amdYear: 2020, expected: "IEC 60601-1:2005+A1:2012+A2:2020" },
  { label: "IEC 60601-1-2", base: "IEC\\s*60601-1-2", year: 2014, amd: 1, amdYear: 2020, expected: "IEC 60601-1-2:2014+A1:2020" },
  { label: "IEC 60601-1-8", base: "IEC\\s*60601-1-8", year: 2006, amd: 2, amdYear: 2020, expected: "IEC 60601-1-8:2006+A1:2012+A2:2020" },
  { label: "IEC 60601-1-11", base: "IEC\\s*60601-1-11", year: 2015, amd: 1, amdYear: 2020, expected: "IEC 60601-1-11:2015+A1:2020" },
  { label: "IEC 62366-1", base: "IEC\\s*62366-1", year: 2015, amd: 1, amdYear: 2020, expected: "IEC 62366-1:2015+A1:2020" },
  { label: "IEC 62304", base: "IEC\\s*62304", year: 2006, amd: 1, amdYear: 2015, expected: "IEC 62304:2006+A1:2015" },
  { label: "IEC 61010-1", base: "IEC\\s*61010-1", year: 2010, amd: 1, amdYear: 2016, expected: "IEC 61010-1:2010+A1:2016" },
];
const AMD_LIST = "((?:\\s*[+/]\\s*(?:A|AMD)\\s*\\d+\\s*:\\s*\\d{4})*)";

/** Ignore a citation that ends this close to a chunk boundary: the next chunk (200-char overlap) has it whole. */
const EDGE = 25;

type Chunk = { text: string; lastChunk: boolean };

function standardsIssues(chunks: Chunk[]): StandardsIssue[] {
  const issues = new Map<string, StandardsIssue>();
  const atEdge = (c: Chunk, m: RegExpMatchArray) =>
    !c.lastChunk && (m.index ?? 0) + m[0].length > c.text.length - EDGE;
  const clean = (s: string) => s.replace(/\s+/g, "");

  for (const c of chunks) {
    // Edition older than the reference edition (e.g. ISO 14971:2007).
    for (const ref of STANDARD_REFS) {
      for (const m of c.text.matchAll(new RegExp(ref.pattern.source, "gi"))) {
        if (Number(m[1]) < ref.year && !issues.has(ref.label))
          issues.set(ref.label, { standard: ref.label, cited: `${ref.label}:${m[1]}`, expected: ref.expected });
      }
    }
    // Reference edition cited without the amendment the reference list expects.
    for (const ref of AMENDMENT_REFS) {
      const re = new RegExp(`${ref.base}(?![\\d-])\\s*:\\s*${ref.year}${AMD_LIST}`, "gi");
      for (const m of c.text.matchAll(re)) {
        if (atEdge(c, m)) continue;
        const has = new RegExp(`(?:A|AMD)\\s*${ref.amd}\\s*:\\s*${ref.amdYear}`, "i").test(m[1] ?? "");
        if (!has && !issues.has(ref.label))
          issues.set(ref.label, { standard: ref.label, cited: clean(m[0]).replace(/^IEC/, "IEC "), expected: ref.expected });
      }
    }
  }
  return [...issues.values()];
}

// ---------- Review information stated in the document ----------

const TODAY = () => new Date().toISOString().slice(0, 10);

function sentenceAround(text: string, index: number, length: number): string {
  const start = Math.max(text.lastIndexOf(". ", index) + 2, index - 120, 0);
  const endDot = text.indexOf(".", index + length);
  const end = Math.min(endDot === -1 ? text.length : endDot + 1, index + length + 120);
  return text.slice(start, end).trim();
}

/** Latest review date stated in the text, e.g. "Labeling reviewed … on 2025-11-04", "Management review held 2025-12-10". */
function statedReview(chunks: Chunk[]): { date: string; evidence: string } | null {
  const re = /\breview(?:ed)?\b(?:\s+held)?[^.]{0,120}?\b(\d{4}-\d{2}-\d{2})\b/gi;
  let best: { date: string; evidence: string } | null = null;
  const today = TODAY();
  for (const c of chunks)
    for (const m of c.text.matchAll(re)) {
      const date = m[1];
      if (Number.isNaN(Date.parse(date)) || date > today) continue;
      if (!best || date > best.date) best = { date, evidence: sentenceAround(c.text, m.index ?? 0, m[0].length) };
    }
  return best;
}

/** Review cycle stated in the text, e.g. "reviewed quarterly", "Requalification annually". */
function statedCycle(chunks: Chunk[]): { cycle: DocumentReviewCycle; evidence: string } | null {
  const re = /\b(?:reviewed|review|requalification|requalified|updated)\s+(quarterly|annually|yearly|every\s+(?:3\s+months|12\s+months|year|two\s+years|2\s+years))\b|\b(quarterly|annual|yearly)\s+(?:review|requalification)\b/gi;
  for (const c of chunks)
    for (const m of c.text.matchAll(re)) {
      const w = (m[1] ?? m[2] ?? "").toLowerCase();
      const cycle: DocumentReviewCycle = /quarter|3\s+months/.test(w)
        ? "Quarterly"
        : /two|2\s+years/.test(w)
          ? "Biennial"
          : "Annual";
      return { cycle, evidence: sentenceAround(c.text, m.index ?? 0, m[0].length) };
    }
  return null;
}

// ---------- Dates ----------

function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

// ---------- Rows ----------

function toRow(
  doc: ProductDocument & { productId: string },
  chunks: Chunk[],
  policy: Record<string, DocumentReviewCycle>,
): DocumentReviewRow {
  const statedC = statedCycle(chunks);
  const [cycle, cycleSource, cycleEvidence]: [DocumentReviewCycle, DocumentReviewRow["cycleSource"], string | null] =
    doc.reviewCycle
      ? [doc.reviewCycle, "recorded", null]
      : statedC
        ? [statedC.cycle, "document", statedC.evidence]
        : [policy[doc.docType] ?? "On change", "default", null];

  const stated = statedReview(chunks);
  let lastReviewedOn: string | null = null;
  let lastReviewedSource: DocumentReviewRow["lastReviewedSource"] = null;
  let lastReviewedEvidence: string | null = null;
  if (doc.lastReviewedOn && doc.reviewBasis === "manual") {
    [lastReviewedOn, lastReviewedSource] = [doc.lastReviewedOn, "manual"];
  } else if (stated) {
    [lastReviewedOn, lastReviewedSource, lastReviewedEvidence] = [stated.date, "document", stated.evidence];
  } else if (doc.lastReviewedOn) {
    [lastReviewedOn, lastReviewedSource] = [doc.lastReviewedOn, doc.reviewBasis === "assumed" ? "assumed" : "manual"];
  }

  const periodic = cycle !== "On change";
  const dueOn = periodic && lastReviewedOn ? addMonths(lastReviewedOn, CYCLE_MONTHS[cycle]) : null;
  const daysToDue = dueOn ? daysBetween(TODAY(), dueOn) : null;
  const issues = standardsIssues(chunks);

  const status: DocumentReviewStatus =
    daysToDue !== null && daysToDue < 0
      ? "Overdue"
      : issues.length
        ? "Review needed"
        : daysToDue !== null && daysToDue <= DUE_SOON_DAYS[cycle]
          ? "Due soon"
          : daysToDue !== null
            ? "Current"
            : periodic
              ? "No review date"
              : "Review on change";

  return {
    id: doc.id,
    productId: doc.productId,
    docType: doc.docType,
    fileName: doc.fileName,
    uploadedOn: String(doc.createdAt).slice(0, 10),
    cycle,
    cycleSource,
    cycleEvidence,
    lastReviewedOn,
    lastReviewedSource,
    lastReviewedEvidence,
    dueOn,
    daysToDue,
    status,
    standardsIssues: issues,
    note: doc.reviewNote,
  };
}

const ORDER: DocumentReviewStatus[] = ["Overdue", "Review needed", "Due soon", "No review date", "Current", "Review on change"];

/** Review rows for the documents of the given products, keyed by product id (most urgent first). */
export async function getDocumentReviews(productIds: string[]) {
  const [docs, policy] = await Promise.all([listDocumentsForProducts(productIds), reviewPolicy()]);
  const text = await documentReviewText(docs.map((d) => d.id));
  const chunksByDoc = new Map<string, Chunk[]>();
  for (const t of text) {
    const list = chunksByDoc.get(t.documentId) ?? [];
    list.push({ text: t.text, lastChunk: t.lastChunk });
    chunksByDoc.set(t.documentId, list);
  }

  const byProduct: Record<string, DocumentReviewRow[]> = {};
  for (const d of docs) {
    const list = byProduct[d.productId] ?? (byProduct[d.productId] = []);
    list.push(toRow(d, chunksByDoc.get(d.id) ?? [], policy));
  }
  for (const rows of Object.values(byProduct))
    rows.sort(
      (a, b) =>
        ORDER.indexOf(a.status) - ORDER.indexOf(b.status) ||
        (a.daysToDue ?? Infinity) - (b.daysToDue ?? Infinity) ||
        a.docType.localeCompare(b.docType),
    );

  const all = Object.values(byProduct).flat();
  const count = (s: DocumentReviewStatus) => all.filter((r) => r.status === s).length;
  return {
    byProduct,
    summary: {
      total: all.length,
      overdue: count("Overdue"),
      reviewNeeded: count("Review needed"),
      dueSoon: count("Due soon"),
      noReviewDate: count("No review date"),
      current: count("Current"),
      onChange: count("Review on change"),
      assumedDates: all.filter((r) => r.lastReviewedSource === "assumed").length,
    },
    standardsDisclaimer: STANDARDS_DISCLAIMER,
  };
}
