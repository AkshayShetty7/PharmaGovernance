import { query } from "../db.js";
import { NotFoundError } from "../utils/errors.js";
import type {
  ChangeRequestDetail,
  GuidanceChunk,
  StandardsFlag,
} from "../types.js";

interface ReportRow {
  id: string;
  change_id: string;
  output: ChangeRequestDetail;
  standards_flags: StandardsFlag[];
  cited_guidance: GuidanceChunk[];
  reviewed_by: string | null;
  approved_at: string | null;
  created_at: string;
}

export async function saveReport(
  changeId: string,
  output: ChangeRequestDetail,
  standardsFlags: StandardsFlag[],
  citedGuidance: GuidanceChunk[],
): Promise<ReportRow> {
  const res = await query<ReportRow>(
    `INSERT INTO reports (change_id, output, standards_flags, cited_guidance)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [
      changeId,
      JSON.stringify(output),
      JSON.stringify(standardsFlags),
      JSON.stringify(citedGuidance),
    ],
  );
  return res.rows[0];
}

export async function getLatestReportForChange(
  changeId: string,
): Promise<ReportRow> {
  const res = await query<ReportRow>(
    `SELECT * FROM reports WHERE change_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [changeId],
  );
  if (res.rows.length === 0)
    throw new NotFoundError(`No report found for change ${changeId}`);
  return res.rows[0];
}

export interface ReportSummary {
  reportId: string;
  changeId: string;
  title: string;
  product: string;
  changeType: string;
  impactLevel: string;
  impactScore: number | null;
  createdAt: string;
}

export async function listReports(): Promise<ReportSummary[]> {
  const res = await query<{
    id: string;
    display_id: string;
    title: string | null;
    product: string | null;
    change_type: string;
    impact_level: string | null;
    impact_score: string | null;
    created_at: string;
  }>(
    `SELECT DISTINCT ON (r.change_id)
            r.id, COALESCE(c.display_id, c.id::text) AS display_id,
            r.output->>'title' AS title, r.output->>'product' AS product,
            c.change_type, r.output->>'impactLevel' AS impact_level,
            r.output->>'impactScore' AS impact_score, r.created_at
     FROM reports r JOIN changes c ON c.id = r.change_id AND c.archived_at IS NULL
     ORDER BY r.change_id, r.created_at DESC`,
  );
  return res.rows
    .map((r) => ({
      reportId: r.id,
      changeId: r.display_id,
      title: r.title ?? "",
      product: r.product ?? "",
      changeType: r.change_type,
      impactLevel: r.impact_level ?? "Pending",
      impactScore: r.impact_score === null ? null : Number(r.impact_score),
      createdAt: r.created_at,
    }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function hasReportForChange(changeId: string): Promise<boolean> {
  const res = await query(
    "SELECT 1 FROM reports WHERE change_id = $1 LIMIT 1",
    [changeId],
  );
  return (res.rowCount ?? 0) > 0;
}
