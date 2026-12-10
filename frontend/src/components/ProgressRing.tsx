export default function ProgressRing({
  percent,
  size = 160,
  thickness = 16,
  color = "var(--red-600)",
  track = "var(--ink-200)",
}: {
  percent: number;
  size?: number;
  thickness?: number;
  color?: string;
  track?: string;
}) {
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (percent / 100) * circumference;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={track}
          strokeWidth={thickness}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={thickness}
          strokeDasharray={`${dash} ${circumference - dash}`}
          strokeLinecap="round"
        />
      </g>
      <text
        x={size / 2}
        y={size / 2 - 6}
        textAnchor="middle"
        fontSize="30"
        fontWeight="700"
        fill="var(--ink-900)"
      >
        {percent}%
      </text>
      <text
        x={size / 2}
        y={size / 2 + 18}
        textAnchor="middle"
        fontSize="11.5"
        fill="var(--ink-400)"
      >
        Impact score
      </text>
    </svg>
  );
}