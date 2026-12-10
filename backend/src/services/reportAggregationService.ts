/**
 * Management report over results that another workflow produces:
 *  - Compliance Validation report: aggregates the stored Compliance Validation runs
 *    (latest per product + policy). It never runs a validation itself.
 */
import {
  validationHistory,
  type ComplianceValidation,
  type OverallStatus,
} from "../repository/complianceRepository.js";
import {
  analyzeValidation,
  buildCertificationRows,
  countryForPolicy,
  geographyName,
  type CertificationRow,
} from "./certificationService.js";
import { countryByCode } from "../utils/countries.js";

const STATUSES: OverallStatus[] = ["Compliant", "Gaps found", "Needs review"];

export async function getComplianceValidationReport() {
  const { thresholds, rows: certs, latestByProductPolicy } = await buildCertificationRows();

  const rows = [...latestByProductPolicy.values()].map((v) => {
    const country = countryForPolicy(v.policy);
    const productCerts = certs.filter((c) => c.productId === v.productId && c.countryCode === country);
    const a = analyzeValidation(v);
    return {
      validationId: v.id,
      productId: v.productId,
      productName: v.productName,
      policy: v.policy,
      countryCode: country,
      geography: geographyName(country),
      authority:
        [...new Set(productCerts.map((c) => c.authority))].join(", ") || countryByCode(country)?.authority || "—",
      certifications: productCerts.map((c) => ({
        id: c.id,
        label: [c.certType, c.certNumber].filter(Boolean).join(" "),
        status: c.status,
      })),
      validationDate: v.createdAt,
      runStatus: v.status,
      purpose: v.purpose,
      requirementsEvaluated: a.counts.requirementsEvaluated,
      compliant: a.counts.met,
      partiallyCompliant: a.counts.partial,
      nonCompliant: a.counts.notMet,
      notAssessable: a.counts.notAssessable,
      documentsRequiringChanges: a.documentsRequiringUpdate.length,
      missingDocuments: a.missingDocuments.length,
      overallStatus: v.overallStatus,
    };
  });
  rows.sort((a, b) => (a.validationDate < b.validationDate ? 1 : -1));

  // Product + policy pairs that have a tracked certification but no validation yet.
  const pending = new Map<string, { productId: string; productName: string; geography: string }>();
  for (const c of certs) {
    if (!c.policy || c.status === "Withdrawn") continue;
    const key = `${c.productId}|${c.policy}`;
    if (!latestByProductPolicy.has(key))
      pending.set(key, { productId: c.productId, productName: c.productName, geography: c.geography });
  }

  const byStatus = STATUSES.map((s) => ({ label: s, value: rows.filter((r) => r.overallStatus === s).length }));
  const group = (keyOf: (r: (typeof rows)[number]) => string[]) => {
    const m = new Map<string, Record<OverallStatus, number>>();
    for (const r of rows)
      for (const k of keyOf(r)) {
        const g = m.get(k) ?? { Compliant: 0, "Gaps found": 0, "Needs review": 0 };
        g[r.overallStatus]++;
        m.set(k, g);
      }
    return [...m.entries()].map(([label, counts]) => ({ label, ...counts }));
  };

  const remediation = certs
    .filter((c) => c.latestValidation && c.latestValidation.documentsRequiringUpdate + c.latestValidation.missingDocuments > 0)
    .map(pickCert);
  const upcomingWithGaps = certs
    .filter(
      (c) =>
        c.daysRemaining !== null &&
        c.daysRemaining <= thresholds.renewalDueDays &&
        c.policy &&
        (!c.latestValidation || c.latestValidation.overallStatus !== "Compliant"),
    )
    .sort((a, b) => (a.daysRemaining ?? 0) - (b.daysRemaining ?? 0))
    .map(pickCert);

  const [topGaps, trend] = [
    buildTopGaps([...latestByProductPolicy.values()]),
    await buildTrend().catch(() => [] as TrendMonth[]),
  ];

  return {
    topGaps,
    trend,
    summary: {
      productsAssessed: new Set(rows.map((r) => r.productId)).size,
      assessments: rows.length,
      compliant: byStatus[0].value,
      gapsFound: byStatus[1].value,
      needsReview: byStatus[2].value,
      assessmentsPending: pending.size,
      documentsRequiringUpdate: rows.reduce((n, r) => n + r.documentsRequiringChanges, 0),
    },
    byStatus,
    byGeography: group((r) => [r.geography]),
    byAuthority: group((r) => r.authority.split(", ")),
    rows,
    pending: [...pending.values()],
    remediation,
    upcomingWithGaps,
  };
}

// ---------- Most common gaps (latest run per product + policy) ----------

export interface TopGap {
  kind: "Requirement" | "Missing document";
  label: string;
  area: string;
  citation: string;
  /** Distinct product + policy results with this gap. */
  count: number;
  notMet: number;
  partial: number;
  products: string[];
}

function buildTopGaps(runs: ComplianceValidation[], limit = 10): TopGap[] {
  const m = new Map<string, TopGap & { seen: Set<string> }>();
  const add = (key: string, base: Omit<TopGap, "count" | "notMet" | "partial" | "products">, run: ComplianceValidation, status: string) => {
    let g = m.get(key);
    if (!g) m.set(key, (g = { ...base, count: 0, notMet: 0, partial: 0, products: [], seen: new Set() }));
    const who = `${run.productId}|${run.policy}`;
    if (g.seen.has(who)) return;
    g.seen.add(who);
    g.count++;
    if (status === "Not met" || status === "missing") g.notMet++;
    else g.partial++;
    const label = `${run.productName} (${run.policy === "US-FDA" ? "US" : "EU"})`;
    if (!g.products.includes(label)) g.products.push(label);
  };
  for (const run of runs) {
    for (const f of run.findings as any[]) {
      const status = String(f.status ?? "");
      if (status !== "Not met" && status !== "Partially met") continue;
      if (f.area === "Required documents") continue; // counted from the checklist below
      const requirement = String(f.requirement ?? "").trim();
      if (!requirement) continue;
      add(`r:${requirement.toLowerCase()}`, { kind: "Requirement", label: requirement, area: String(f.area ?? ""), citation: String(f.citation ?? "") }, run, status);
    }
    for (const i of run.checklist as any[]) {
      if (!i.required || i.status !== "missing") continue;
      const label = String(i.label ?? i.key ?? "").trim();
      if (!label) continue;
      add(`d:${label.toLowerCase()}`, { kind: "Missing document", label, area: "Required documents", citation: String(i.basis ?? "") }, run, "missing");
    }
  }
  return [...m.values()]
    .sort((a, b) => b.count - a.count || b.notMet - a.notMet || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map(({ seen: _seen, ...g }) => g);
}

// ---------- Trend (all runs, last 12 months) ----------

export interface TrendMonth {
  month: string; // YYYY-MM
  runs: number;
  Compliant: number;
  "Gaps found": number;
  "Needs review": number;
  /** Requirements met / requirements evaluated across the month's runs, 0–100; null without runs. */
  requirementsMetPct: number | null;
}

async function buildTrend(months = 12): Promise<TrendMonth[]> {
  const runs = await validationHistory(months);
  const now = new Date();
  const out: TrendMonth[] = [];
  const idx = new Map<string, TrendMonth>();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const month = d.toISOString().slice(0, 7);
    const row: TrendMonth = { month, runs: 0, Compliant: 0, "Gaps found": 0, "Needs review": 0, requirementsMetPct: null };
    out.push(row);
    idx.set(month, row);
  }
  const met = new Map<string, { met: number; total: number }>();
  for (const r of runs) {
    const month = r.createdAt.slice(0, 7);
    const row = idx.get(month);
    if (!row) continue;
    row.runs++;
    if (r.overallStatus in row) row[r.overallStatus]++;
    const s = r.summary as Record<string, number>;
    const n = (k: string) => (typeof s[k] === "number" ? s[k] : 0);
    const total = n("met") + n("partial") + n("notMet") + n("notAssessable");
    const acc = met.get(month) ?? { met: 0, total: 0 };
    acc.met += n("met");
    acc.total += total;
    met.set(month, acc);
  }
  for (const row of out) {
    const acc = met.get(row.month);
    row.requirementsMetPct = acc && acc.total ? Math.round((acc.met / acc.total) * 100) : null;
  }
  return out;
}

function pickCert(c: CertificationRow) {
  return {
    id: c.id,
    productName: c.productName,
    geography: c.geography,
    certType: c.certType,
    expiresOn: c.expiresOn,
    daysRemaining: c.daysRemaining,
    status: c.status,
    complianceStatus: c.latestValidation?.overallStatus ?? null,
    documentsRequiringUpdate: (c.latestValidation?.documentsRequiringUpdate ?? 0) + (c.latestValidation?.missingDocuments ?? 0),
    validationId: c.latestValidation?.id ?? null,
  };
}

