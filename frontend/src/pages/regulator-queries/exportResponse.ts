/**
 * Export one regulatory response (questions + answers + sources) as PDF or Word (.docx).
 * The libraries are loaded on demand so they don't add to the initial bundle.
 */
import { regulatorQueryApi, type QueryItem, type RegulatorQuery } from "../../api/regulatorQueries";
import { formatDate, formatDateTime } from "../../utils/formatDate";

const DISCLAIMER =
  "Answers are AI drafts built from the device's documents and must be reviewed by Regulatory Affairs before use. " +
  "Nothing is sent to FDA or a notified body from this application.";

const pct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
const answerLabel = (i: QueryItem) =>
  !i.answer ? "No answer yet" : i.answerOrigin === "edited" ? "Human edited" : "AI draft";
const fileBase = (r: RegulatorQuery) =>
  `${r.displayId}-${r.productName}`.replace(/\(Demo\)/gi, "").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").replace(/-$/, "");

/** Header details shown at the top of both formats. */
function details(r: RegulatorQuery): [string, string][] {
  const rows: [string, string][] = [
    ["Response ID", r.displayId],
    ["Device", r.productName],
    ["Regulator", r.authority],
  ];
  if (r.regulatorReference) rows.push(["Reference", r.regulatorReference]);
  if (r.mode === "respond") {
    if (r.receivedOn) rows.push(["Received", formatDate(r.receivedOn)]);
    if (r.dueOn) rows.push(["Due", formatDate(r.dueOn)]);
  }
  rows.push(["Status", r.status]);
  if (r.status === "Saved") rows.push(["Saved by", `${r.savedBy ?? "—"} on ${formatDateTime(r.savedAt)}`]);
  rows.push(["Questions", `${r.counts.answered} of ${r.counts.questions} answered`]);
  if (r.notes) rows.push(["Notes", r.notes]);
  return rows;
}

/** Answer markdown → plain lines. Bullets become "• ", emphasis markers are dropped. */
function plainLines(md: string): string[] {
  return md
    .replace(/\r/g, "")
    .split("\n")
    .map((l) =>
      l
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s*[-*+]\s+/, "• ")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/(^|\W)[*_]([^*_\s][^*_]*)[*_](?=\W|$)/g, "$1$2"),
    );
}

function itemMeta(i: QueryItem) {
  const parts = [answerLabel(i)];
  if (i.answer) parts.push(`Confidence ${pct(i.confidence)}`);
  if (i.reviewed) parts.push("Reviewed");
  if (i.topic) parts.push(i.topic);
  return parts.join("  ·  ");
}

// ---------------------------------------------------------------- PDF

/** jsPDF's built-in fonts only cover Latin-1, so map common typography to safe characters. */
function latin1(s: string) {
  return s
    .replace(/[“”„]/g, '"')
    .replace(/[‘’‚]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/•/g, "·")
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, "?");
}

export async function buildPdf(r: RegulatorQuery): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setProperties({ title: `${r.displayId} — ${r.title}`, subject: "Regulatory response", creator: "Regulatory Affairs" });

  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 50;
  const CW = W - M * 2;
  let y = M;

  const ensure = (h: number) => {
    if (y + h > H - M) {
      doc.addPage();
      y = M;
    }
  };
  const write = (text: string, opts: { size?: number; bold?: boolean; color?: [number, number, number]; indent?: number; gap?: number } = {}) => {
    const { size = 10.5, bold = false, color = [27, 37, 89], indent = 0, gap = 4 } = opts;
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lh = size * 1.35;
    for (const line of doc.splitTextToSize(latin1(text), CW - indent) as string[]) {
      ensure(lh);
      doc.text(line, M + indent, y + size);
      y += lh;
    }
    y += gap;
  };
  const rule = () => {
    ensure(12);
    doc.setDrawColor(213, 218, 240);
    doc.line(M, y, W - M, y);
    y += 12;
  };

  write("Regulatory Response", { size: 9, bold: true, color: [67, 97, 238], gap: 2 });
  write(r.title, { size: 18, bold: true, gap: 10 });

  doc.setFontSize(10);
  for (const [k, v] of details(r)) {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(110, 118, 151);
    ensure(14);
    doc.text(latin1(k), M, y + 10);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(27, 37, 89);
    const lines = doc.splitTextToSize(latin1(v), CW - 110) as string[];
    lines.forEach((l, idx) => {
      if (idx) ensure(14);
      doc.text(l, M + 110, y + 10);
      y += 14;
    });
  }
  y += 6;
  rule();

  for (const i of r.items) {
    ensure(60);
    write(`Q${i.n}. ${i.question}`, { size: 12, bold: true, gap: 3 });
    write(itemMeta(i), { size: 9, color: [110, 118, 151], gap: 6 });
    if (i.answer) {
      for (const l of plainLines(i.answer)) {
        if (!l.trim()) {
          y += 5;
          continue;
        }
        write(l, { indent: l.startsWith("• ") ? 10 : 0, gap: 1 });
      }
      y += 4;
    } else {
      write("No answer yet.", { color: [110, 118, 151] });
    }
    if (i.citations.length) {
      write("Sources", { size: 9.5, bold: true, color: [59, 69, 105], gap: 2 });
      for (const c of i.citations) {
        const kind = c.kind === "guidance" ? "Guidance" : c.docType ?? "Device document";
        write(`[${c.n}] ${c.fileName} (${kind}, match ${pct(c.score)})`, { size: 9, color: [59, 69, 105], indent: 8, gap: 1 });
      }
      y += 4;
    }
    rule();
  }

  write(DISCLAIMER, { size: 8.5, color: [110, 118, 151] });

  // Footer on every page.
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(163, 170, 198);
    doc.text(latin1(`${r.displayId} · ${r.productName}`), M, H - 24);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 24, { align: "right" });
  }
  return doc.output("blob");
}

// ---------------------------------------------------------------- Word

export async function buildDocx(r: RegulatorQuery): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, BorderStyle } = await import("docx");
  const muted = "6E7697";
  const children: InstanceType<typeof Paragraph>[] = [
    new Paragraph({ children: [new TextRun({ text: "REGULATORY RESPONSE", bold: true, size: 18, color: "4361EE" })] }),
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: r.title })] }),
    ...details(r).map(
      ([k, v]) =>
        new Paragraph({
          spacing: { after: 40 },
          children: [new TextRun({ text: `${k}: `, bold: true, color: muted }), new TextRun({ text: v })],
        }),
    ),
  ];

  for (const i of r.items) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 320 },
        border: { top: { style: BorderStyle.SINGLE, size: 4, color: "D5DAF0", space: 8 } },
        children: [new TextRun({ text: `Q${i.n}. ${i.question}` })],
      }),
      new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: itemMeta(i), size: 18, color: muted })] }),
    );
    if (i.answer) {
      for (const l of plainLines(i.answer)) {
        if (!l.trim()) continue;
        children.push(
          l.startsWith("• ")
            ? new Paragraph({ bullet: { level: 0 }, children: [new TextRun(l.slice(2))] })
            : new Paragraph({ spacing: { after: 100 }, children: [new TextRun(l)] }),
        );
      }
    } else {
      children.push(new Paragraph({ children: [new TextRun({ text: "No answer yet.", italics: true, color: muted })] }));
    }
    if (i.citations.length) {
      children.push(new Paragraph({ spacing: { before: 120 }, children: [new TextRun({ text: "Sources", bold: true, size: 20 })] }));
      for (const c of i.citations) {
        const kind = c.kind === "guidance" ? "Guidance" : c.docType ?? "Device document";
        children.push(
          new Paragraph({
            indent: { left: 240 },
            children: [new TextRun({ text: `[${c.n}] ${c.fileName} (${kind}, match ${pct(c.score)})`, size: 18, color: "3B4569" })],
          }),
        );
      }
    }
  }

  children.push(
    new Paragraph({ spacing: { before: 400 }, children: [new TextRun({ text: DISCLAIMER, size: 16, italics: true, color: muted })] }),
  );

  const doc = new Document({
    creator: "Regulatory Affairs",
    title: `${r.displayId} — ${r.title}`,
    styles: { default: { document: { run: { font: "Calibri", size: 21 } } } },
    sections: [{ children }],
  });
  return Packer.toBlob(doc);
}

// ---------------------------------------------------------------- actions

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The list rows may be summaries, so always load the full record (with answers) first. */
const load = (id: string) => regulatorQueryApi.get(id);

export async function downloadPdf(id: string) {
  const r = await load(id);
  saveBlob(await buildPdf(r), `${fileBase(r)}.pdf`);
}

export async function downloadDocx(id: string) {
  const r = await load(id);
  saveBlob(await buildDocx(r), `${fileBase(r)}.docx`);
}

/** Opens the response as a PDF in a new tab. The tab is opened first so pop-up blockers allow it. */
export async function openPdfInNewTab(id: string) {
  const tab = window.open("", "_blank");
  if (tab) {
    tab.opener = null;
    tab.document.title = "Preparing PDF…";
    tab.document.body.style.font = "14px system-ui, sans-serif";
    tab.document.body.textContent = "Preparing PDF…";
  }
  try {
    const url = URL.createObjectURL(await buildPdf(await load(id)));
    if (tab) tab.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}
