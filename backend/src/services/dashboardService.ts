import { query } from "../db.js";

export interface DashboardStats {
  totalRequests: { value: number; delta: string };
  pendingReview: { value: number; sub: string };
  highRisk: { value: number; sub: string };
  regulatoryReviews: { value: number; sub: string };
  recentlyApproved: { value: number; sub: string };
}

const count = (sql: string) =>
  query<{ count: string }>(sql).then((r) => Number(r.rows[0].count));

export async function getDashboardStats(): Promise<DashboardStats> {
  const [
    total,
    last30,
    prev30,
    pending,
    pendingLines,
    highRisk,
    regReview,
    approved14,
  ] = await Promise.all([
    count("SELECT count(*)::text FROM active_changes"),
    count(
      "SELECT count(*)::text FROM active_changes WHERE created_at >= now() - interval '30 days'",
    ),
    count(
      "SELECT count(*)::text FROM active_changes WHERE created_at >= now() - interval '60 days' AND created_at < now() - interval '30 days'",
    ),
    count(
      "SELECT count(*)::text FROM active_changes WHERE status NOT IN ('Approved', 'Rejected')",
    ),
    count(
      `SELECT count(DISTINCT p.product_line)::text FROM active_changes c JOIN products p ON p.id = c.product_id
       WHERE c.status NOT IN ('Approved', 'Rejected')`,
    ),
    count(
      "SELECT count(*)::text FROM active_changes WHERE risk = 'High' AND status NOT IN ('Approved', 'Rejected')",
    ),
    count(
      "SELECT count(*)::text FROM active_changes WHERE status = 'Regulatory Review'",
    ),
    count(
      "SELECT count(*)::text FROM active_changes WHERE status = 'Approved' AND updated_at >= now() - interval '14 days'",
    ),
  ]);

  let delta = `${last30} in the last 30 days`;
  if (prev30 > 0) {
    const pct = Math.round(((last30 - prev30) / prev30) * 100);
    delta = `${pct >= 0 ? "+" : ""}${pct}% vs previous 30 days`;
  }

  return {
    totalRequests: { value: total, delta },
    pendingReview: {
      value: pending,
      sub: `Across ${pendingLines} product line${pendingLines === 1 ? "" : "s"}`,
    },
    highRisk: { value: highRisk, sub: "Open, high regulatory impact" },
    regulatoryReviews: {
      value: regReview,
      sub: "Currently in regulatory review",
    },
    recentlyApproved: { value: approved14, sub: "In the last 2 weeks" },
  };
}

export async function getChangesByProductLine(): Promise<
  { label: string; value: number }[]
> {
  const res = await query<{ label: string | null; value: string }>(
    `SELECT p.product_line AS label, count(*)::text AS value
     FROM active_changes c JOIN products p ON p.id = c.product_id
     GROUP BY p.product_line ORDER BY count(*) DESC`,
  );
  return res.rows.map((r) => ({
    label: r.label || "Unassigned",
    value: Number(r.value),
  }));
}

export async function getChangesByStatus(): Promise<
  { label: string; value: number }[]
> {
  const res = await query<{ label: string; value: string }>(
    `SELECT status AS label, count(*)::text AS value FROM active_changes GROUP BY status ORDER BY count(*) DESC`,
  );
  return res.rows.map((r) => ({ label: r.label, value: Number(r.value) }));
}

export async function getChangesByRisk(): Promise<
  { label: string; value: number }[]
> {
  const res = await query<{ label: string; value: string }>(
    `SELECT COALESCE(risk, 'Pending') AS label, count(*)::text AS value FROM active_changes GROUP BY 1`,
  );
  return res.rows.map((r) => ({ label: r.label, value: Number(r.value) }));
}

export async function getImpactByAuthority(): Promise<
  {
    authority: string;
    region: string;
    high: number;
    medium: number;
    low: number;
  }[]
> {
  const res = await query<{
    authority: string;
    region: string;
    high: string;
    medium: string;
    low: string;
  }>(
    `WITH latest AS (
       SELECT DISTINCT ON (r.change_id) r.output FROM reports r JOIN active_changes c ON c.id = r.change_id
     ORDER BY r.change_id, r.created_at DESC
     ),
     a AS (
       SELECT x->>'authority' AS authority, x->>'region' AS region, x->>'impact' AS impact
       FROM latest, jsonb_array_elements(COALESCE(output->'authorities', '[]'::jsonb)) AS x
     )
     SELECT authority, max(region) AS region,
            count(*) FILTER (WHERE impact = 'High')::text AS high,
            count(*) FILTER (WHERE impact = 'Medium')::text AS medium,
            count(*) FILTER (WHERE impact = 'Low')::text AS low
     FROM a WHERE authority IS NOT NULL
     GROUP BY authority ORDER BY count(*) DESC`,
  );
  return res.rows.map((r) => ({
    authority: r.authority,
    region: r.region ?? "",
    high: Number(r.high),
    medium: Number(r.medium),
    low: Number(r.low),
  }));
}
