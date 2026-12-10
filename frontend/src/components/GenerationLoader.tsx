import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * Centred loader for long AI work (document generation, submission drafts).
 * - `starting`: shown immediately after the click, before the server answers.
 * - `items`: work still queued/running (e.g. "CER · CHG-1037"); drives "2 of 5 done".
 * "Continue in background" hides it until the next batch — the work keeps running on the server.
 */
export default function GenerationLoader({
  items = [],
  current,
  starting = false,
  title = "Generating documents…",
  note = "Each document takes about 20–60 seconds.",
  allowBackground = true,
}: {
  items?: string[];
  current?: string | null;
  starting?: boolean;
  title?: string;
  note?: string;
  allowBackground?: boolean;
}) {
  const [hidden, setHidden] = useState(false);
  const total = useRef(0);
  const active = starting || items.length > 0;

  // Size of the running batch, for "2 of 5 done". Reset when it finishes.
  if (!active) total.current = 0;
  else if (items.length > total.current) total.current = items.length;

  useEffect(() => {
    if (!active) setHidden(false); // show again for the next batch
  }, [active]);

  if (!active || hidden) return null;
  const done = total.current - items.length;

  return (
    <div className="gen-loader-backdrop" role="status" aria-live="polite">
      <div className="gen-loader-box">
        <Loader2 size={34} className="spin" style={{ color: "var(--brand)" }} />
        <div className="gen-loader-title">{title}</div>
        <div className="gen-loader-sub">
          {current ? <>Writing <strong>{current}</strong></> : items.length ? "Waiting for the AI" : "Starting…"}
          {total.current > 1 && <> · {done} of {total.current} done</>}
        </div>
        {total.current > 1 && (
          <div className="gen-loader-track">
            <div className="gen-loader-fill" style={{ width: `${Math.max(4, (done / total.current) * 100)}%` }} />
          </div>
        )}
        {note && <div className="muted-note" style={{ marginTop: 8 }}>{note}</div>}
        {allowBackground && items.length > 0 && (
          <button className="btn btn-secondary" style={{ marginTop: 14 }} onClick={() => setHidden(true)}>
            Continue in background
          </button>
        )}
      </div>
    </div>
  );
}
