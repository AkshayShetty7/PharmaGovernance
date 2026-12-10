import { Fragment, type ReactNode } from "react";
import CiteChip, { type CiteInfo } from "./CiteChip";

/**
 * Small, safe Markdown renderer for assistant answers (no HTML injection: everything
 * becomes React elements). Supports paragraphs, #–#### headings, - / * / 1. lists,
 * **bold**, *italic*, `code`, and citation markers like [3] (rendered via onCite).
 */
export default function MiniMarkdown({
  text,
  onCite,
  citeTitle,
  validCites,
  citeInfo,
  streaming,
}: {
  text: string;
  onCite?: (n: number) => void;
  /** Tooltip for a citation chip (defaults to "Source n"). */
  citeTitle?: (n: number) => string;
  /** Only these numbers become citation chips (others stay as plain text). */
  validCites?: Set<number>;
  /** Hover-card preview for a citation (file, page, excerpt). */
  citeInfo?: (n: number) => CiteInfo | null | undefined;
  streaming?: boolean;
}) {
  const blocks = parseBlocks(text);
  const inline = (s: string, key: string) => renderInline(s, key, onCite, validCites, citeTitle, citeInfo);
  return (
    <>
      {blocks.map((b, i) => {
        const last = streaming && i === blocks.length - 1 ? <span className="cursor" /> : null;
        if (b.kind === "h") {
          const H = b.level <= 2 ? "h3" : "h4";
          return <H key={i}>{inline(b.text, `h${i}`)}{last}</H>;
        }
        if (b.kind === "ul" || b.kind === "ol") {
          const L = b.kind;
          return (
            <L key={i}>
              {b.items.map((it, j) => (
                <li key={j}>
                  {inline(it, `l${i}-${j}`)}
                  {j === b.items.length - 1 ? last : null}
                </li>
              ))}
            </L>
          );
        }
        return b.kind === "p" ? <p key={i}>{inline(b.text, `p${i}`)}{last}</p> : null;
      })}
      {streaming && !blocks.length && <span className="cursor" />}
    </>
  );
}

type Block = { kind: "p"; text: string } | { kind: "h"; level: number; text: string } | { kind: "ul" | "ol"; items: string[] };

function parseBlocks(text: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (!line.trim()) {
      flush();
    } else if (h) {
      flush();
      out.push({ kind: "h", level: h[1].length, text: h[2] });
    } else if (ul || ol) {
      flush();
      const kind = ul ? "ul" : "ol";
      const prev = out[out.length - 1];
      const item = (ul ?? ol)![1];
      if (prev && prev.kind === kind) prev.items.push(item);
      else out.push({ kind, items: [item] });
    } else {
      const prev = out[out.length - 1];
      // Continuation line of a list item (indented text after a bullet).
      if (!para.length && prev && (prev.kind === "ul" || prev.kind === "ol") && /^\s{2,}/.test(raw)) {
        prev.items[prev.items.length - 1] += ` ${line.trim()}`;
      } else para.push(line.trim());
    }
  }
  flush();
  return out;
}

const TOKEN = /(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}\](?:\[\d{1,2}\])*|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

function renderInline(
  s: string,
  key: string,
  onCite?: (n: number) => void,
  valid?: Set<number>,
  citeTitle?: (n: number) => string,
  citeInfo?: (n: number) => CiteInfo | null | undefined,
): ReactNode {
  const parts = s.split(TOKEN);
  return parts.map((p, i) => {
    const k = `${key}-${i}`;
    if (!p) return null;
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <strong key={k}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2) return <code key={k}>{p.slice(1, -1)}</code>;
    if (/^\[\d{1,2}\]/.test(p)) {
      const nums = [...p.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1]));
      return (
        <Fragment key={k}>
          {nums.map((n, j) =>
            !valid || valid.has(n) ? (
              <CiteChip
                key={j}
                n={n}
                info={citeInfo?.(n) ?? (citeTitle ? { title: citeTitle(n) } : null)}
                onClick={onCite ? () => onCite(n) : undefined}
              />
            ) : (
              <span key={j}>[{n}]</span>
            ),
          )}
        </Fragment>
      );
    }
    if ((p.startsWith("*") && p.endsWith("*")) || (p.startsWith("_") && p.endsWith("_"))) {
      if (p.length > 2) return <em key={k}>{p.slice(1, -1)}</em>;
    }
    return <Fragment key={k}>{p}</Fragment>;
  });
}
