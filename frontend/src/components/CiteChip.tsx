import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileText } from "lucide-react";

/** What the hover card shows for one citation. */
export interface CiteInfo {
  title: string;
  /** Small line under the title, e.g. "Page 4 · Risk management file". */
  meta?: string;
  excerpt?: string;
  /** Footer hint, e.g. "Click to open the document". */
  action?: string;
}

const OPEN_DELAY = 120;
const CLOSE_DELAY = 150;
const CARD_W = 340;

/**
 * Citation number chip ([3]) with a hover card that previews the source: file name, page / type
 * and the cited excerpt. Clicking the chip runs `onClick` (e.g. open the document).
 * The card is portalled to <body> so scrolling chat panes don't clip it.
 */
export default function CiteChip({ n, info, onClick }: { n: number; info?: CiteInfo | null; onClick?: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null);

  const show = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const above = r.top > 240 && window.innerHeight - r.bottom < 260;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - CARD_W / 2), window.innerWidth - CARD_W - 8);
      setPos({ top: above ? r.top - 8 : r.bottom + 8, left, above });
    }, OPEN_DELAY);
  };
  const hide = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPos(null), CLOSE_DELAY);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // Close when the page / chat scrolls — the chip moves away from the card.
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [pos]);

  const label = info?.title ?? `Source ${n}`;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="cite"
        onClick={onClick}
        onMouseEnter={info ? show : undefined}
        onMouseLeave={info ? hide : undefined}
        onFocus={info ? show : undefined}
        onBlur={info ? hide : undefined}
        aria-label={label}
        title={info ? undefined : label}
      >
        {n}
      </button>
      {info &&
        pos &&
        createPortal(
          <div
            className={"cite-card" + (pos.above ? " above" : "")}
            role="tooltip"
            style={{ top: pos.top, left: pos.left, width: CARD_W }}
            onMouseEnter={() => clearTimeout(timer.current)}
            onMouseLeave={hide}
          >
            <div className="cite-card-head">
              <span className="cite-card-n">{n}</span>
              <FileText size={14} className="cite-card-icon" />
              <span className="cite-card-title">{info.title}</span>
            </div>
            {info.meta && <div className="cite-card-meta">{info.meta}</div>}
            {info.excerpt && <blockquote className="cite-card-excerpt">{info.excerpt}</blockquote>}
            {info.action && onClick && (
              <button type="button" className="cite-card-action" onClick={onClick}>
                {info.action} →
              </button>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
