import path from "node:path";
import { pdfToText } from "./pdfText.js";
import mammoth from "mammoth";
import ExcelJS from "exceljs";
import { ValidationError } from "./errors.js";

/**
 * Turns an uploaded change document into plain text for the analysis pipeline.
 *
 * Supported: PDF, Word (.docx and legacy .doc), RTF, OpenDocument text (.odt),
 * PowerPoint (.pptx), Excel (.xlsx), CSV, TXT, Markdown.
 * Not supported (rejected with a clear message): legacy .xls/.ppt, images —
 * those need OCR or a converter and would otherwise fail silently.
 *
 * .doc needs the "word-extractor" package and .pptx/.odt need "jszip"
 * (npm install word-extractor jszip). They are loaded only when such a file arrives.
 *
 * Files are checked by extension AND leading bytes, so a renamed binary can't
 * slip through as ".txt". Extracted text is capped so one large file can't
 * crowd out everything else in the LLM prompt.
 */

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file
export const MAX_FILES = 5;
const MAX_TEXT_CHARS_PER_FILE = 60_000;
const MAX_SHEET_ROWS = 2_000; // BOMs can be big; keep the first N rows per sheet

type Kind = "pdf" | "docx" | "doc" | "rtf" | "odt" | "pptx" | "xlsx" | "text";

const KIND_BY_EXT: Record<string, Kind> = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".doc": "doc",
  ".rtf": "rtf",
  ".odt": "odt",
  ".pptx": "pptx",
  ".xlsx": "xlsx",
  ".csv": "text",
  ".txt": "text",
  ".md": "text",
};

/** Technical documentation is searched in chunks, so it can be much longer than a change document. */
export const MAX_DOSSIER_TEXT_CHARS = 1_500_000;

export const ACCEPTED_EXTENSIONS = Object.keys(KIND_BY_EXT);

export interface ExtractedDocument {
  fileName: string;
  kind: Kind;
  sizeBytes: number;
  text: string;
  truncated: boolean;
}

function kindFor(fileName: string): Kind {
  const ext = path.extname(fileName).toLowerCase();
  const kind = KIND_BY_EXT[ext];
  if (!kind) {
    throw new ValidationError(
      `"${fileName}": unsupported file type. Accepted: ${ACCEPTED_EXTENSIONS.join(", ")}. ` +
        `Save .xls/.ppt files as .xlsx/.pptx; scanned images need OCR first.`
    );
  }
  return kind;
}

function assertSignature(fileName: string, kind: Kind, buf: Buffer): void {
  const isPdf = buf.subarray(0, 5).toString("latin1") === "%PDF-";
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04; // docx/xlsx/pptx/odt are zip
  const isOle = buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])); // legacy .doc
  const isRtf = buf.subarray(0, 5).toString("latin1") === "{\\rtf";
  const ok =
    (kind === "pdf" && isPdf) ||
    ((kind === "docx" || kind === "xlsx" || kind === "pptx" || kind === "odt") && isZip) ||
    (kind === "doc" && isOle) ||
    (kind === "rtf" && isRtf) ||
    (kind === "text" && !buf.subarray(0, 8192).includes(0)); // no NUL bytes in text files
  if (!ok) throw new ValidationError(`"${fileName}": file contents don't match its extension.`);
}

/** Loads an optional package by name (kept out of the static import graph). */
async function optional(pkg: string): Promise<any> {
  try {
    const mod = await import(pkg);
    return mod.default ?? mod;
  } catch {
    throw new ValidationError(`Reading this file type needs the "${pkg}" package on the server (npm install ${pkg}).`);
  }
}

async function docToText(buf: Buffer): Promise<string> {
  const WordExtractor = await optional("word-extractor");
  const doc = await new WordExtractor().extract(buf);
  return [doc.getBody(), doc.getFootnotes?.(), doc.getEndnotes?.()].filter(Boolean).join("\n");
}

const xmlText = (xml: string) =>
  xml
    .replace(/<\/(a:p|text:p|text:h|w:p)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

async function pptxToText(buf: Buffer): Promise<string> {
  const JSZip = await optional("jszip");
  const zip = await JSZip.loadAsync(buf);
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  const out: string[] = [];
  for (const [i, name] of slides.entries()) {
    out.push(`## Slide ${i + 1}`, xmlText(await zip.file(name).async("string")));
    const notes = zip.file(name.replace("slides/slide", "notesSlides/notesSlide"));
    if (notes) out.push(`Notes: ${xmlText(await notes.async("string"))}`);
  }
  return out.join("\n");
}

async function odtToText(buf: Buffer): Promise<string> {
  const JSZip = await optional("jszip");
  const zip = await JSZip.loadAsync(buf);
  const content = zip.file("content.xml");
  return content ? xmlText(await content.async("string")) : "";
}

/** Plain text from RTF: drops destinations/control words, keeps paragraphs and escaped characters. */
const RTF_SKIP = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "headerl", "headerr", "footerl", "footerr", "object", "listtable", "listoverridetable", "rsidtbl", "generator", "themedata", "datastore", "latentstyles"]);

export function rtfToText(rtf: string): string {
  let out = "";
  let i = 0;
  const n = rtf.length;
  /** Skips from an opening "{" to its matching "}". */
  const skipGroup = () => {
    let depth = 0;
    for (; i < n; i++) {
      const ch = rtf[i];
      if (ch === "\\") i++; // escaped char
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        i++;
        return;
      }
    }
  };
  while (i < n) {
    const ch = rtf[i];
    if (ch === "{") {
      // Ignorable destination ({\* …}) or a known non-text group → skip it whole.
      const m = /^\{\\(\*|[a-z]+)/.exec(rtf.slice(i, i + 40));
      if (m && (m[1] === "*" || RTF_SKIP.has(m[1]))) {
        skipGroup();
        continue;
      }
      i++;
    } else if (ch === "}") {
      i++;
    } else if (ch === "\\") {
      const next = rtf[i + 1];
      if (next === "'" ) {
        out += Buffer.from([parseInt(rtf.slice(i + 2, i + 4), 16) || 32]).toString("latin1");
        i += 4;
      } else if (next === "\\" || next === "{" || next === "}") {
        out += next;
        i += 2;
      } else {
        const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i, i + 40));
        if (!m) {
          i += 2;
          continue;
        }
        const [all, word, num] = m;
        if (word === "par" || word === "line" || word === "row") out += "\n";
        else if (word === "tab" || word === "cell") out += "\t";
        else if (word === "u" && num) {
          out += String.fromCharCode(((Number(num) % 65536) + 65536) % 65536);
          i += all.length;
          if (rtf[i] === "?") i++; // ASCII fallback char
          continue;
        }
        i += all.length;
      }
    } else if (ch === "\r" || ch === "\n") {
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

async function xlsxToText(buf: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out: string[] = [];
  wb.eachSheet((sheet) => {
    out.push(`## Sheet: ${sheet.name}`);
    let rows = 0;
    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (rows++ >= MAX_SHEET_ROWS) return;
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell) => cells.push((cell.text ?? "").replace(/\s+/g, " ").trim()));
      out.push(cells.join(" | "));
    });
    if (rows > MAX_SHEET_ROWS) out.push(`…[${rows - MAX_SHEET_ROWS} more rows not included]`);
  });
  return out.join("\n");
}

export async function extractDocumentText(
  file: { originalname: string; size: number; buffer: Buffer },
  opts: { maxChars?: number } = {}
): Promise<ExtractedDocument> {
  const maxChars = opts.maxChars ?? MAX_TEXT_CHARS_PER_FILE;
  const fileName = path.basename(file.originalname);
  const kind = kindFor(fileName);
  assertSignature(fileName, kind, file.buffer);

  let text: string;
  try {
    switch (kind) {
      case "pdf":
        text = await pdfToText(file.buffer);
        break;
      case "docx":
        text = (await mammoth.extractRawText({ buffer: file.buffer })).value;
        break;
      case "doc":
        text = await docToText(file.buffer);
        break;
      case "rtf":
        text = rtfToText(file.buffer.toString("latin1"));
        break;
      case "odt":
        text = await odtToText(file.buffer);
        break;
      case "pptx":
        text = await pptxToText(file.buffer);
        break;
      case "xlsx":
        text = await xlsxToText(file.buffer);
        break;
      default:
        text = file.buffer.toString("utf8");
    }
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError(`"${fileName}": could not read the file (corrupt or password-protected?).`);
  }

  text = text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) {
    throw new ValidationError(
      `"${fileName}": no readable text found. If it's a scanned PDF, run OCR on it first.`
    );
  }

  const truncated = text.length > maxChars;
  return {
    fileName,
    kind,
    sizeBytes: file.size,
    text: truncated ? text.slice(0, maxChars) : text,
    truncated,
  };
}
