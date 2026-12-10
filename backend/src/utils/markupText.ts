/**
 * Minimal HTML/XML -> plain text conversion for regulation text pulled from
 * eCFR (XML) and EUR-Lex (HTML). Avoids a parser dependency; good enough for
 * feeding rule text into an LLM prompt, not for faithful rendering.
 */
const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&#39;": "'",
  "&nbsp;": " ",
  "&sect;": "§",
  "&ndash;": "–",
  "&mdash;": "—",
};

export function markupToText(markup: string): string {
  return markup
    // HTML <head> is lowercase; eCFR XML uses uppercase <HEAD> for section titles, which we keep.
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<head[\s>][\s\S]*?<\/head>/g, "")
    .replace(/<\/(p|div\d*|h[1-6]|li|tr|table|head|hd|sectno|subject)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    // Table cells (EUR-Lex lists "(a) | text" as tables): keep a space between cells.
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&[a-z]+;|&#39;/gi, (e) => ENTITIES[e.toLowerCase()] ?? " ")
    // Non-breaking and other Unicode spaces (EU texts write "Article&#160;1") → plain space,
    // so headings like "Article 1" match.
    .replace(/[ \t  -   　]+/g, " ")
    .replace(/[​﻿]/g, "")
    .replace(/ *\n */g, "\n")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** Truncate long rule text so a single section can't blow up the prompt. */
export function truncate(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)} …[truncated]`;
}
