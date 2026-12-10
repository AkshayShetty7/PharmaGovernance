interface Bar {
  label: string;
  value: number;
  color: string;
}

export default function StatusBarChart({ data }: { data: Bar[] }) {
  const max = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className="status-bars">
      {data.map((d) => (
        <div className="status-bar-col" key={d.label}>
          <div className="status-bar-value">{d.value}</div>
          <div className="status-bar-track">
            <div
              className="status-bar-fill"
              style={{
                height: `${(d.value / max) * 100}%`,
                background: d.color,
              }}
            />
          </div>
          <div className="status-bar-label">{d.label}</div>
        </div>
      ))}
    </div>
  );
}
