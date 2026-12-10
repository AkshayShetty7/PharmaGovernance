import { useEffect, useState } from "react";

type GaugeTone = "green" | "amber" | "red" | "gray";

/** Green at or above the gate, amber from 60 %, red below. */
function toneFor(value: number | null | undefined, gate: number): GaugeTone {
  if (value == null) return "gray";
  return value >= gate ? "green" : value >= 0.6 ? "amber" : "red";
}

/**
 * Small radial gauge (0–1) with the percentage in the middle. The ring fills in on mount.
 * Optional `parts` show as mini bars beside it (e.g. AI estimate / grounded in documents).
 */
export default function ConfidenceGauge({
  value,
  gate = 0.75,
  label = "Confidence",
  size = 44,
  parts,
}: {
  value: number | null | undefined;
  gate?: number;
  label?: string;
  size?: number;
  parts?: { label: string; value: number | null | undefined }[];
}) {
  const tone = toneFor(value, gate);
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value ?? 0));
  // Start empty, then fill — animates via the CSS transition on stroke-dashoffset.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(v));
    return () => cancelAnimationFrame(raf);
  }, [v]);
  const pct = value == null ? "—" : `${Math.round(v * 100)}%`;
  const gatePct = Math.round(gate * 100);

  return (
    <div className={`gauge tone-${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value == null ? undefined : Math.round(v * 100)}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="gauge-ring" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className="gauge-track" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="gauge-fill"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - shown)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        {/* Tick at the confidence gate */}
        <line
          x1={size / 2}
          y1={stroke / 2 - 2}
          x2={size / 2}
          y2={stroke / 2 + stroke + 1}
          className="gauge-gate"
          transform={`rotate(${gate * 360} ${size / 2} ${size / 2})`}
        />
        <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="gauge-text" style={{ fontSize: size * 0.27 }}>
          {pct}
        </text>
      </svg>
      <div className="gauge-side">
        <div className="gauge-label">
          {label}
          <span className="gauge-gate-note">gate {gatePct}%</span>
        </div>
        {parts?.map((p) => {
          const pv = Math.max(0, Math.min(1, p.value ?? 0));
          return (
            <div key={p.label} className="gauge-part">
              <span className="gauge-part-label">{p.label}</span>
              <span className={`gauge-bar tone-${toneFor(p.value, gate)}`}>
                <span style={{ width: `${(p.value == null ? 0 : shown ? pv : 0) * 100}%` }} />
              </span>
              <span className="gauge-part-val">{p.value == null ? "—" : `${Math.round(pv * 100)}%`}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
