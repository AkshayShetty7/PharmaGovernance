/** Colours for the SVG charts. They are CSS variables (defined in index.css) so the charts follow the light/dark theme. */
export const CERT_STATUS_HEX: Record<string, string> = {
  Active: "var(--chart-green)",
  "Expiring Soon": "var(--chart-amber)",
  "Renewal Due": "var(--chart-blue)",
  "Recertification Due": "var(--chart-purple)",
  Expired: "var(--chart-red)",
  Suspended: "var(--chart-slate)",
  Withdrawn: "var(--chart-slate-soft)",
};

export const OVERALL_HEX: Record<string, string> = {
  Compliant: "var(--chart-green)",
  "Gaps found": "var(--chart-red)",
  "Needs review": "var(--chart-amber)",
};

export const PALETTE = [
  "var(--chart-blue)",
  "var(--chart-green)",
  "var(--chart-amber)",
  "var(--chart-slate)",
  "var(--chart-purple)",
  "var(--chart-cyan)",
  "var(--chart-pink)",
  "var(--chart-lime)",
];