import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Counts a number up from 0 (or from its previous value) with an ease-out curve.
 * Non-numeric values (e.g. "BOM") are shown as they are.
 */
export default function CountUp({ value, duration = 900 }: { value: number | string; duration?: number }) {
  const target = typeof value === "number" ? value : Number.NaN;
  const [shown, setShown] = useState(() => (Number.isFinite(target) && !reduceMotion() ? 0 : target));
  const from = useRef(0);

  useEffect(() => {
    if (!Number.isFinite(target)) return;
    if (reduceMotion()) {
      setShown(target);
      return;
    }
    const start = performance.now();
    const begin = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(begin + (target - begin) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  if (!Number.isFinite(target)) return <>{value}</>;
  const decimals = Number.isInteger(target) ? 0 : 1;
  return <span style={{ fontVariantNumeric: "tabular-nums" }}>{shown.toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals })}</span>;
}

/**
 * Trend line under a stat. Text that starts with a signed percentage ("+12% vs previous 30 days")
 * gets an up / down arrow and colour; anything else is shown as plain text.
 * `goodWhenUp` = false flips the colours (e.g. more high-risk changes is bad).
 */
export function Trend({ text, goodWhenUp = true }: { text: ReactNode; goodWhenUp?: boolean }) {
  const m = typeof text === "string" ? text.match(/^([+-]?\d+(?:\.\d+)?)%/) : null;
  if (!m) return <div className="stat-delta">{text}</div>;
  const pct = Number(m[1]);
  const dir = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
  const good = dir === "flat" ? null : (dir === "up") === goodWhenUp;
  const Icon = dir === "up" ? ArrowUpRight : dir === "down" ? ArrowDownRight : Minus;
  return (
    <div className={"stat-delta trend" + (good === null ? "" : good ? " good" : " bad")}>
      <span className="trend-badge">
        <Icon size={13} />
        {Math.abs(pct)}%
      </span>
      {String(text).slice(m[0].length).trim()}
    </div>
  );
}
