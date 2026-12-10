import { useEffect, useState } from "react";

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Reveals `text` progressively, like a streamed answer, when `active` is true.
 * For answers that arrive from the server in one block. Takes 0.7–2.5 s depending on
 * length, stops at a word boundary each frame, and skips the effect for reduced motion.
 * Returns the visible part and whether it is still typing.
 */
export function useTypewriter(text: string, active: boolean): { shown: string; typing: boolean } {
  const [count, setCount] = useState(active && !reduceMotion() ? 0 : text.length);
  const [prev, setPrev] = useState({ text, active });

  // New text or toggled on/off: restart (state adjusted during render, no effect needed).
  if (prev.text !== text || prev.active !== active) {
    setPrev({ text, active });
    setCount(active && !reduceMotion() ? 0 : text.length);
  }

  useEffect(() => {
    if (!active || reduceMotion()) return;
    const total = text.length;
    const duration = Math.min(2500, Math.max(700, total * 6));
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      let n = Math.round(total * t);
      // Finish the current word so text doesn't flicker mid-word.
      if (n < total) {
        const space = text.indexOf(" ", n);
        n = space === -1 ? total : space;
      }
      setCount(n);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, active]);

  const shown = text.slice(0, count);
  return { shown, typing: active && count < text.length };
}
