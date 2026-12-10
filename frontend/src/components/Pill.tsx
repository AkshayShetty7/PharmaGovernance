import type { ReactNode } from "react";

type PillColor = "red" | "amber" | "green" | "blue" | "gray" | "purple";

const riskColor: Record<string, PillColor> = {
  High: "red",
  Medium: "amber",
  Low: "green",
};

const statusColor: Record<string, PillColor> = {
  Approved: "green",
  Rejected: "red",
  Pending: "gray",
  "Not started": "gray",
  "In progress": "blue",
  Complete: "green",
  "Regulatory Review": "blue",
  "Pending Approval": "purple",
  "Assessment Complete": "green",
  "Engineering Review": "blue",
  Analysis: "amber",
  Analysing: "amber",
  "Analysis Failed": "red",
  "Quality Review": "blue",
  Submit: "gray",
};

export function Pill({ children, color, plain }: { children: ReactNode; color: PillColor; plain?: boolean }) {
  return <span className={`pill pill-${color}${plain ? " pill-plain" : ""}`}>{children}</span>;
}

export function RiskPill({ level }: { level: string }) {
  return <Pill color={riskColor[level] ?? "gray"}>{level}</Pill>;
}

/** Country-level impact of a change (country plan). */
export const impactColor: Record<string, PillColor> = {
  "Filing required": "red",
  "Notification required": "amber",
  "Needs RA review": "purple",
  "Internal action only": "blue",
  "No impact": "green",
  "Not assessed": "gray",
};

export function ImpactPill({ impact }: { impact: string }) {
  return <Pill color={impactColor[impact] ?? "gray"}>{impact}</Pill>;
}

/** Certification tracking status (derived from the expiry date + thresholds). */
export const certStatusColor: Record<string, PillColor> = {
  Active: "green",
  "Expiring Soon": "amber",
  "Renewal Due": "blue",
  "Recertification Due": "purple",
  Expired: "red",
  Suspended: "gray",
  Withdrawn: "gray",
};

export function CertStatusPill({ status }: { status: string }) {
  return <Pill color={certStatusColor[status] ?? "gray"}>{status}</Pill>;
}

/** Renewal readiness — mapped from the reassessment's Compliance Validation result. */
export const readinessColor: Record<string, PillColor> = {
  Ready: "green",
  "Review needed": "amber",
  "Not ready": "red",
  "Not assessed": "gray",
  "Not supported": "gray",
};

export function ReadinessPill({ readiness }: { readiness: string }) {
  return (
    <Pill color={readinessColor[readiness] ?? "gray"} plain={readiness === "Not supported"}>
      {readiness}
    </Pill>
  );
}

export function StatusPill({ status }: { status: string }) {
  return <Pill color={statusColor[status] ?? "gray"}>{status}</Pill>;
}
