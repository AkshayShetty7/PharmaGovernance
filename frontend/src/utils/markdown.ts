/**
 * Minimal Markdown → HTML for previewing / exporting regulator drafts:
 * headings, bold/italic, bullet & numbered lists, tables, paragraphs.
 * All text is HTML-escaped first, so document content can't inject markup.
 */

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inline(s: string): string {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/\[TO BE COMPLETED:([^\]]*)\]/g, '<mark>[TO BE COMPLETED:$1]</mark>');
}

const cells = (row: string) =>
  row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;

  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  const flush = () => {
    flushPara();
    flushList();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const isTable = /^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "");

    if (!line.trim()) flush();
    else if (h) {
      flush();
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    } else if (isTable) {
      flush();
      const head = cells(line);
      i += 1; // separator row
      const rows: string[][] = [];
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) rows.push(cells(lines[++i]));
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>` +
          rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("") +
          "</tbody></table>",
      );
    } else if (ul || ol) {
      flushPara();
      const tag = ul ? "ul" : "ol";
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push((ul ?? ol)![1]);
    } else {
      flushList();
      para.push(line);
    }
  }
  flush();
  return out.join("\n");
}

/** A Word-openable .doc (HTML with Word's MIME type) — good enough to hand to RA for formatting. */
export function markdownToWordBlob(md: string, title: string): Blob {
  const html =
    `<html><head><meta charset="utf-8"><title>${esc(title)}</title>` +
    `<style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt}table{border-collapse:collapse}` +
    `td,th{border:1px solid #999;padding:4px 6px;vertical-align:top}mark{background:#fff3b0}</style>` +
    `</head><body>${markdownToHtml(md)}</body></html>`;
  return new Blob(["﻿", html], { type: "application/msword" });
}
