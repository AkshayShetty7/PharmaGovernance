import { db, query, type Queryable } from "../db.js";
import { NotFoundError } from "../utils/errors.js";
import { COUNTRIES } from "../utils/countries.js";

const ASSESSMENT_COLUMNS = `
  ca.id, ca.change_id, ca.country_code, ca.authority, ca.impact, ca.impact_source,
  ca.assessment_level, ca.pathway, ca.rationale, ca.status,
  to_char(ca.planned_start, 'YYYY-MM-DD') AS planned_start,
  ca.prep_days, ca.ha_approval_days, ca.notes, ca.updated_at
`;

export interface CountryAssessmentRow {
  id: string;
  change_id: string;
  country_code: string;
  authority: string;
  impact: string;
  impact_source: "ai" | "manual" | "none" | "rules";
  assessment_level: string | null;
  pathway: string | null;
  rationale: string | null;
  status: string;
  planned_start: string | null;
  prep_days: number | null;
  ha_approval_days: number | null;
  notes: string | null;
  updated_at: string;
}

export interface RaActionRow {
  id: string;
  assessment_id: string;
  title: string;
  action_type: string | null;
  owner: string | null;
  due_date: string | null;
  status: string;
  notes: string | null;
  source: "ai" | "manual";
  created_at: string;
}

const ACTION_COLUMNS = `
  a.id, a.assessment_id, a.title, a.action_type, a.owner,
  to_char(a.due_date, 'YYYY-MM-DD') AS due_date, a.status, a.notes, a.source, a.created_at
`;

export async function ensureCountryRows(
  changeId: string,
  conn: Queryable = db,
): Promise<void> {
  const codes = COUNTRIES.map((c) => c.code);
  const authorities = COUNTRIES.map((c) => c.authority);
  await conn.query(
    `INSERT INTO country_assessments (change_id, country_code, authority)
     SELECT $1, u.code, u.authority FROM unnest($2::text[], $3::text[]) AS u(code, authority)
     ON CONFLICT (change_id, country_code) DO NOTHING`,
    [changeId, codes, authorities],
  );
}

export async function listAssessments(
  changeId: string,
): Promise<CountryAssessmentRow[]> {
  const res = await query<CountryAssessmentRow>(
    `SELECT ${ASSESSMENT_COLUMNS} FROM country_assessments ca WHERE ca.change_id = $1`,
    [changeId],
  );
  const order = COUNTRIES.map((c) => c.code);
  return res.rows.sort(
    (a, b) => order.indexOf(a.country_code) - order.indexOf(b.country_code),
  );
}

export async function getAssessment(
  changeId: string,
  countryCode: string,
): Promise<CountryAssessmentRow> {
  const res = await query<CountryAssessmentRow>(
    `SELECT ${ASSESSMENT_COLUMNS} FROM country_assessments ca WHERE ca.change_id = $1 AND ca.country_code = $2`,
    [changeId, countryCode.toUpperCase()],
  );
  if (!res.rows[0])
    throw new NotFoundError(`No ${countryCode} assessment for this change`);
  return res.rows[0];
}

export async function applyAiImpact(
  id: string,
  expectedSource: "ai" | "none" | "rules",
  fields: {
    impact: string;
    impactSource: "ai" | "none" | "rules";
    assessmentLevel: string | null;
    pathway: string | null;
    rationale: string | null;
  },
): Promise<boolean> {
  const res = await query(
    `UPDATE country_assessments
        SET impact = $3, impact_source = $4, assessment_level = $5, pathway = $6, rationale = $7, updated_at = now()
      WHERE id = $1 AND impact_source = $2`,
    [
      id,
      expectedSource,
      fields.impact,
      fields.impactSource,
      fields.assessmentLevel,
      fields.pathway,
      fields.rationale,
    ],
  );
  return (res.rowCount ?? 0) > 0;
}

const ASSESSMENT_PATCH_COLUMNS: Record<string, string> = {
  impact: "impact",
  impactSource: "impact_source",
  assessmentLevel: "assessment_level",
  rationale: "rationale",
  status: "status",
  plannedStart: "planned_start",
  prepDays: "prep_days",
  haApprovalDays: "ha_approval_days",
  notes: "notes",
};

export async function updateAssessment(
  id: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [id];
  for (const [key, column] of Object.entries(ASSESSMENT_PATCH_COLUMNS)) {
    if (patch[key] === undefined) continue;
    values.push(patch[key] === "" ? null : patch[key]);
    sets.push(`${column} = $${values.length}`);
  }
  if (!sets.length) return;
  await query(
    `UPDATE country_assessments SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`,
    values,
  );
}

export async function setImpactForNotAssessed(
  changeId: string,
  impact: string,
  rationale: string,
): Promise<string[]> {
  const res = await query<{ country_code: string }>(
    `UPDATE country_assessments
        SET impact = $2, impact_source = 'manual', rationale = $3, status = 'Complete', updated_at = now()
      WHERE change_id = $1 AND impact = 'Not assessed'
      RETURNING country_code`,
    [changeId, impact, rationale],
  );
  return res.rows.map((r) => r.country_code);
}

export async function countActions(assessmentId: string): Promise<number> {
  const res = await query<{ n: number }>(
    "SELECT count(*)::int AS n FROM ra_actions WHERE assessment_id = $1",
    [assessmentId],
  );
  return res.rows[0]?.n ?? 0;
}

export async function listActionsForChange(
  changeId: string,
): Promise<RaActionRow[]> {
  const res = await query<RaActionRow>(
    `SELECT ${ACTION_COLUMNS}
       FROM ra_actions a JOIN country_assessments ca ON ca.id = a.assessment_id
      WHERE ca.change_id = $1
      ORDER BY a.created_at ASC`,
    [changeId],
  );
  return res.rows;
}

export interface ActionInput {
  title?: string;
  actionType?: string | null;
  owner?: string | null;
  dueDate?: string | null;
  status?: string;
  notes?: string | null;
}

export async function insertAction(
  assessmentId: string,
  a: ActionInput & { title: string },
  source: "ai" | "manual" = "manual",
): Promise<RaActionRow> {
  const res = await query<RaActionRow>(
    `WITH ins AS (
       INSERT INTO ra_actions (assessment_id, title, action_type, owner, due_date, status, notes, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *
     )
     SELECT ${ACTION_COLUMNS} FROM ins a`,
    [
      assessmentId,
      a.title,
      a.actionType || null,
      a.owner || null,
      a.dueDate || null,
      a.status ?? "Not started",
      a.notes || null,
      source,
    ],
  );
  return res.rows[0];
}

const ACTION_PATCH_COLUMNS: Record<string, string> = {
  title: "title",
  actionType: "action_type",
  owner: "owner",
  dueDate: "due_date",
  status: "status",
  notes: "notes",
};

export async function updateAction(
  assessmentId: string,
  actionId: string,
  patch: ActionInput,
): Promise<RaActionRow> {
  const sets: string[] = [];
  const values: unknown[] = [actionId, assessmentId];
  for (const [key, column] of Object.entries(ACTION_PATCH_COLUMNS)) {
    const v = (patch as Record<string, unknown>)[key];
    if (v === undefined) continue;
    values.push(v === "" ? null : v);
    sets.push(`${column} = $${values.length}`);
  }
  const res = await query<RaActionRow>(
    `WITH upd AS (
       UPDATE ra_actions SET ${[...sets, "updated_at = now()"].join(", ")}
        WHERE id = $1 AND assessment_id = $2 RETURNING *
     )
     SELECT ${ACTION_COLUMNS} FROM upd a`,
    values,
  );
  if (!res.rows[0]) throw new NotFoundError("Action not found");
  return res.rows[0];
}

export async function deleteAction(
  assessmentId: string,
  actionId: string,
): Promise<RaActionRow> {
  const res = await query<RaActionRow>(
    `WITH del AS (DELETE FROM ra_actions WHERE id = $1 AND assessment_id = $2 RETURNING *)
     SELECT ${ACTION_COLUMNS} FROM del a`,
    [actionId, assessmentId],
  );
  if (!res.rows[0]) throw new NotFoundError("Action not found");
  return res.rows[0];
}

// --- Change search ----------------------------------------------------------

export interface ChangeSearchFilters {
  q?: string;
  productLine?: string;
  owner?: string;
  status?: string;
  risk?: string;
  country?: string;
  impact?: string;
  from?: string; // YYYY-MM-DD (submitted on/after)
  to?: string; // YYYY-MM-DD (submitted on/before)
  limit?: number;
}

export interface ChangeSearchRow {
  display_id: string | null;
  id: string;
  product_name: string;
  model: string | null;
  product_line: string | null;
  change_type: string;
  risk: string | null;
  status: string;
  owner: string | null;
  created_at: string;
  plm_ref: string | null;
  countries: { country: string; impact: string; status: string }[] | null;
}

export async function searchChanges(
  f: ChangeSearchFilters,
): Promise<{ rows: ChangeSearchRow[]; total: number }> {
  const where: string[] = ["c.archived_at IS NULL"];
  const values: unknown[] = [];
  const add = (sql: (n: string) => string, value: unknown) => {
    values.push(value);
    where.push(sql(`$${values.length}`));
  };

  if (f.q) {
    add(
      (n) =>
        `(c.display_id ILIKE ${n} OR p.name ILIKE ${n} OR p.model ILIKE ${n} OR c.description ILIKE ${n} OR c.change_type ILIKE ${n}` +
        ` OR EXISTS (SELECT 1 FROM plm_change_notices pn WHERE pn.change_id = c.id AND pn.external_id ILIKE ${n}))`,
      `%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`,
    );
  }
  if (f.productLine) add((n) => `p.product_line = ${n}`, f.productLine);
  if (f.owner) add((n) => `c.owner = ${n}`, f.owner);
  if (f.status) add((n) => `c.status = ${n}`, f.status);
  if (f.risk) add((n) => `c.risk = ${n}`, f.risk);
  if (f.from) add((n) => `c.created_at >= ${n}::date`, f.from);
  if (f.to) add((n) => `c.created_at < (${n}::date + 1)`, f.to);
  if (f.country || f.impact) {
    const inner: string[] = ["x.change_id = c.id"];
    if (f.country) {
      values.push(f.country.toUpperCase());
      inner.push(`x.country_code = $${values.length}`);
    }
    if (f.impact) {
      values.push(f.impact);
      inner.push(`x.impact = $${values.length}`);
    }
    where.push(
      `EXISTS (SELECT 1 FROM country_assessments x WHERE ${inner.join(" AND ")})`,
    );
  }

  const whereSql = where.join(" AND ");
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 500);

  const [rows, total] = await Promise.all([
    query<ChangeSearchRow>(
      `SELECT c.display_id, c.id, p.name AS product_name, p.model, p.product_line, c.change_type, c.risk,
              c.status, c.owner, c.created_at,
              (SELECT pn.external_id FROM plm_change_notices pn WHERE pn.change_id = c.id
                ORDER BY pn.received_at ASC LIMIT 1) AS plm_ref,
              (SELECT json_agg(json_build_object('country', ca.country_code, 'impact', ca.impact, 'status', ca.status))
                 FROM country_assessments ca WHERE ca.change_id = c.id) AS countries
         FROM changes c JOIN products p ON p.id = c.product_id
        WHERE ${whereSql}
        ORDER BY c.created_at DESC
        LIMIT ${limit}`,
      values,
    ),
    query<{ n: number }>(
      `SELECT count(*)::int AS n FROM changes c JOIN products p ON p.id = c.product_id WHERE ${whereSql}`,
      values,
    ),
  ]);
  return { rows: rows.rows, total: total.rows[0]?.n ?? 0 };
}

/** Distinct values for the search dropdowns. */
export async function searchOptions(): Promise<{
  productLines: string[];
  owners: string[];
  statuses: string[];
}> {
  const res = await query<{
    product_lines: string[] | null;
    owners: string[] | null;
    statuses: string[] | null;
  }>(
    `SELECT
       (SELECT array_agg(DISTINCT p.product_line ORDER BY p.product_line) FROM changes c JOIN products p ON p.id = c.product_id
         WHERE c.archived_at IS NULL AND COALESCE(p.product_line, '') <> '') AS product_lines,
       (SELECT array_agg(DISTINCT c.owner ORDER BY c.owner) FROM changes c
         WHERE c.archived_at IS NULL AND COALESCE(c.owner, '') <> '') AS owners,
       (SELECT array_agg(DISTINCT c.status ORDER BY c.status) FROM changes c WHERE c.archived_at IS NULL) AS statuses`,
  );
  const r = res.rows[0];
  return {
    productLines: r?.product_lines ?? [],
    owners: r?.owners ?? [],
    statuses: r?.statuses ?? [],
  };
}

/** Changes that have no country rows yet (created before this feature, or never opened). */
export async function changeIdsWithoutAssessments(
  limit = 100,
): Promise<string[]> {
  const res = await query<{ id: string }>(
    `SELECT c.id FROM changes c
      WHERE c.archived_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM country_assessments ca WHERE ca.change_id = c.id)
      ORDER BY c.created_at DESC LIMIT $1`,
    [limit],
  );
  return res.rows.map((r) => r.id);
}

export async function applyBulkImpacts(
  changeId: string,
  rows: {
    country: string;
    impact: string;
    source: "ai" | "rules";
    level: string | null;
    pathway: string | null;
    rationale: string | null;
  }[],
): Promise<string[]> {
  if (!rows.length) return [];
  const res = await query<{ country_code: string }>(
    `UPDATE country_assessments ca
        SET impact = u.impact, impact_source = u.source, assessment_level = u.level,
            pathway = u.pathway, rationale = u.rationale, updated_at = now()
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
            AS u(country, impact, source, level, pathway, rationale)
      WHERE ca.change_id = $1 AND ca.country_code = u.country AND ca.impact_source <> 'manual'
      RETURNING ca.country_code`,
    [
      changeId,
      rows.map((r) => r.country),
      rows.map((r) => r.impact),
      rows.map((r) => r.source),
      rows.map((r) => r.level),
      rows.map((r) => r.pathway),
      rows.map((r) => r.rationale),
    ],
  );
  return res.rows.map((r) => r.country_code);
}

export async function seedCountryActionsBulk(
  changeId: string,
  items: {
    country: string;
    title: string;
    actionType: string;
    notes: string;
  }[],
) {
  if (!items.length) return;
  await query(
    `INSERT INTO ra_actions (assessment_id, title, action_type, notes, source)
     SELECT ca.id, u.title, u.action_type, u.notes, 'ai'
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS u(country, title, action_type, notes)
       JOIN country_assessments ca ON ca.change_id = $1 AND ca.country_code = u.country
      WHERE NOT EXISTS (SELECT 1 FROM ra_actions a WHERE a.assessment_id = ca.id)`,
    [
      changeId,
      items.map((i) => i.country),
      items.map((i) => i.title),
      items.map((i) => i.actionType),
      items.map((i) => i.notes),
    ],
  );
}
