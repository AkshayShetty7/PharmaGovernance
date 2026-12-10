import { query } from "../db.js";
import {
  getChangeByDisplayId,
  getChangeById,
  type ChangeRow,
} from "../repository/changeRepository.js";
import { getLatestReportForChange } from "../repository/reportRepository.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import {
  getReviewTimeForProductCode,
  type FdaReviewTime,
} from "../repository/openFdaRepository.js";
import {
  genericDeviceTerm,
  searchActiveLicences,
  type HealthCanadaLicenceLookup,
} from "../repository/healthCanadaRepository.js";
import {
  applyAiImpact,
  changeIdsWithoutAssessments,
  countActions,
  deleteAction,
  ensureCountryRows,
  getAssessment,
  insertAction,
  listActionsForChange,
  listAssessments,
  searchChanges,
  searchOptions,
  setImpactForNotAssessed,
  updateAction,
  updateAssessment,
  type ActionInput,
  type ChangeSearchFilters,
  type CountryAssessmentRow,
  type RaActionRow,
} from "../repository/countryAssessmentRepository.js";
import {
  COUNTRIES,
  IMPACTS,
  countryByCode,
  type CountryImpact,
} from "../utils/countries.js";
import { marketOfAuthority, type Market } from "../utils/markets.js";
import { NotFoundError, ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import {
  assessOtherCountries,
  assessOtherCountriesSafely,
  refreshChangeSkus,
  registrationsByCountry,
} from "./bulkCountryAssessment.js";
import { ensureVariantSkus } from "./variantSeed.js";
import { listBom } from "../repository/productDossierRepository.js";
import {
  changeRegistrationStats,
  changeSkuCounts,
  countSkus,
  listChangeSkus,
  setChangeSkuExcluded,
} from "../repository/skuRepository.js";
import type {
  ChangeRequestDetail,
  RegulatoryDecision,
  SubmissionDecision,
} from "../types.js";

const DECISION_TO_IMPACT: Record<SubmissionDecision, CountryImpact> = {
  "Submission required": "Filing required",
  "Notification required": "Notification required",
  "No submission — document to file": "Internal action only",
  "Needs RA review": "Needs RA review",
};

/** Impacts that end with a health-authority review (so an approval date makes sense). */
const NEEDS_HA_REVIEW = new Set<string>([
  "Filing required",
  "Notification required",
]);

// --- Sync from the AI report --------------------------------------------------

async function latestReport(
  changeId: string,
): Promise<ChangeRequestDetail | null> {
  try {
    return (await getLatestReportForChange(changeId)).output;
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}

function aiFieldsFor(
  market: Market,
  change: ChangeRow,
  detail: ChangeRequestDetail | null,
) {
  const targets = change.target_markets?.length
    ? change.target_markets
    : ["US", "EU"];
  if (!targets.includes(market)) {
    return {
      impact: "Not assessed" as const,
      impactSource: "none" as const,
      assessmentLevel: null,
      pathway: null,
      rationale: `${market} was not selected as a target market for this change.`,
      decision: undefined,
    };
  }
  if (!detail) return null; // analysis still running / failed: leave the row as it is

  const decision = detail.regulatoryDecisions?.find(
    (d) => marketOfAuthority(d) === market,
  );
  const authority = detail.authorities?.find(
    (a) => marketOfAuthority(a) === market,
  );
  if (!decision && !authority) return null;

  return {
    impact: decision
      ? (DECISION_TO_IMPACT[decision.decision] ?? "Needs RA review")
      : ("Needs RA review" as const),
    impactSource: "ai" as const,
    assessmentLevel: authority?.impact ?? null,
    pathway: decision?.pathway ?? null,
    rationale: decision?.rationale ?? authority?.action ?? null,
    decision,
  };
}

/** Default RA actions from the AI decision (only added once, when the AI result first lands). */
async function seedActions(
  assessmentId: string,
  impact: string,
  decision: RegulatoryDecision | undefined,
) {
  if (!decision || (await countActions(assessmentId)) > 0) return;
  const actions: (ActionInput & { title: string })[] = [];
  if (impact === "Filing required" || impact === "Notification required") {
    actions.push({
      title: `Prepare ${decision.pathway || (impact === "Filing required" ? "submission" : "notification")}`,
      actionType: impact === "Filing required" ? "Submission" : "Notification",
    });
  } else if (
    impact === "Internal action only" &&
    decision.ifNoSubmission?.documentType
  ) {
    actions.push({
      title: `Write ${decision.ifNoSubmission.documentType}`,
      actionType: "Documentation",
    });
  }
  for (const item of decision.alwaysRequired ?? []) {
    actions.push({
      title: item.item,
      actionType: "Documentation",
      notes: [
        item.requirement,
        item.status ? `Dossier check: ${item.status}` : "",
      ]
        .filter(Boolean)
        .join(" — "),
    });
  }
  for (const a of actions.slice(0, 12))
    await insertAction(assessmentId, a, "ai");
}

/**
 * Makes sure the change has a row per country and copies the AI result into the
 * US / EU rows (never over an RA override). Safe to call repeatedly.
 */
export async function syncCountryAssessments(changeId: string): Promise<void> {
  const change = await getChangeById(changeId);
  await ensureCountryRows(changeId);
  const detail = await latestReport(changeId);
  const rows = await listAssessments(changeId);
  // With SKUs on record: a market where none of the affected SKUs is registered has nothing to do.
  const regs = detail
    ? await registrationsByCountry(changeId, change.product_id)
    : null;

  for (const country of COUNTRIES) {
    if (!country.aiMarket) continue;
    const row = rows.find((r) => r.country_code === country.code);
    if (!row || row.impact_source === "manual") continue;
    let fields = aiFieldsFor(country.aiMarket, change, detail);
    if (!fields) continue;
    if (
      regs &&
      (regs.get(country.code) ?? 0) === 0 &&
      fields.impactSource === "ai"
    ) {
      fields = {
        ...fields,
        impact: "No impact",
        assessmentLevel: null,
        pathway: "—",
        rationale: `None of the affected SKUs is registered with ${country.authority}. (AI assessment: ${fields.impact}.)`,
        decision: undefined,
      };
    }

    const unchanged =
      row.impact === fields.impact &&
      row.impact_source === fields.impactSource &&
      (row.assessment_level ?? null) === fields.assessmentLevel &&
      (row.pathway ?? null) === fields.pathway &&
      (row.rationale ?? null) === fields.rationale;
    if (unchanged) continue;

    const wrote = await applyAiImpact(row.id, row.impact_source, fields);
    // First AI result for this row -> add the default action list (only the winning writer does this).
    if (wrote && row.impact_source === "none" && fields.impactSource === "ai") {
      await seedActions(row.id, fields.impact, fields.decision);
    }
  }
}

export async function afterAnalysisSafely(changeId: string): Promise<void> {
  await syncCountryAssessmentsSafely(changeId);
  await assessOtherCountriesSafely(changeId);
  await syncCountryAssessmentsSafely(changeId); // apply the "no registration" guard to US/EU with the fresh SKU scope
}

/** Called right after a report is saved. Never fails the analysis. */
export async function syncCountryAssessmentsSafely(
  changeId: string,
): Promise<void> {
  try {
    await syncCountryAssessments(changeId);
  } catch (err) {
    logger.warn(
      `Country assessment sync failed for change ${changeId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// --- Read: the country plan ----------------------------------------------------

function addDays(isoDate: string | null, days: number | null): string | null {
  if (!isoDate || days == null) return null;
  const t = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

type Live<T> = { data: T | null; error?: string; note?: string };

const LIVE_TIMEOUT_MS = 10_000;

/** Live lookups never block or fail the page: errors and slow answers become a message. */
async function live<T>(
  fn: () => Promise<T | null>,
  source: string,
): Promise<Live<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timed out after ${LIVE_TIMEOUT_MS / 1000}s`)),
        LIVE_TIMEOUT_MS,
      );
    });
    return { data: await Promise.race([fn(), timeout]) };
  } catch (err) {
    logger.warn(
      `${source} lookup failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { data: null, error: `${source} is not reachable right now.` };
  } finally {
    clearTimeout(timer);
  }
}

function toView(
  row: CountryAssessmentRow,
  actions: RaActionRow[],
  usReview: FdaReviewTime | null,
) {
  const def = countryByCode(row.country_code);
  const liveDays =
    row.country_code === "US" && usReview ? usReview.medianDays : null;
  const haDays = row.ha_approval_days ?? liveDays;
  const haDaysSource =
    row.ha_approval_days != null
      ? "Entered by RA"
      : liveDays != null
        ? `openFDA live — median of ${usReview!.sampleSize} recent 510(k)s (${usReview!.productCode})`
        : null;
  const needsHa = NEEDS_HA_REVIEW.has(row.impact);
  const plannedSubmission = addDays(row.planned_start, row.prep_days);

  return {
    id: row.id,
    country: row.country_code,
    countryName: def?.name ?? row.country_code,
    authority: row.authority,
    aiAssessed: Boolean(def?.aiMarket),
    liveSource: def?.liveSource ?? null,
    impact: row.impact,
    impactSource: row.impact_source,
    assessmentLevel: row.assessment_level,
    pathway: row.pathway,
    rationale: row.rationale,
    status: row.status,
    notes: row.notes,
    timeline: {
      plannedStart: row.planned_start,
      prepDays: row.prep_days,
      haApprovalDays: row.ha_approval_days,
      effectiveHaApprovalDays: needsHa ? haDays : null,
      haApprovalDaysSource: needsHa ? haDaysSource : null,
      plannedSubmission: needsHa ? plannedSubmission : null,
      expectedApproval: needsHa ? addDays(plannedSubmission, haDays) : null,
      needsHaReview: needsHa,
    },
    actions: actions
      .filter((a) => a.assessment_id === row.id)
      .map((a) => ({
        id: a.id,
        title: a.title,
        actionType: a.action_type,
        owner: a.owner,
        dueDate: a.due_date,
        status: a.status,
        notes: a.notes,
        source: a.source,
      })),
    updatedAt: row.updated_at,
  };
}

export async function getCountryPlan(displayId: string) {
  const change = await getChangeByDisplayId(displayId);
  await syncCountryAssessments(change.id);

  const [rows, actions, productRes] = await Promise.all([
    listAssessments(change.id),
    listActionsForChange(change.id),
    query<{
      name: string;
      model: string | null;
      fda_product_code: string | null;
    }>("SELECT name, model, fda_product_code FROM products WHERE id = $1", [
      change.product_id,
    ]),
  ]);
  const product = productRes.rows[0];
  const productCode = product?.fda_product_code?.trim() || null;
  const caTerm = product ? genericDeviceTerm(product.name) : "";

  const [us, ca] = await Promise.all([
    productCode
      ? live(() => getReviewTimeForProductCode(productCode), "openFDA")
      : Promise.resolve<Live<FdaReviewTime>>({
          data: null,
          note: "Add the FDA product code to the product to get live FDA review times.",
        }),
    caTerm.length >= 3
      ? live(() => searchActiveLicences(caTerm), "Health Canada")
      : Promise.resolve<Live<HealthCanadaLicenceLookup>>({
          data: null,
          note: "Product name too short to search Health Canada.",
        }),
  ]);

  if (await ensureScope(change.id, change.product_id))
    await syncCountryAssessments(change.id);
  const scale = await scaleSummary(change.id, change.product_id, rows);

  return {
    changeId: change.display_id ?? change.id,
    product: {
      id: change.product_id,
      name: product?.name ?? change.product_name,
      model: product?.model ?? null,
      fdaProductCode: productCode,
    },
    scale,
    countries: rows.map((r) => ({
      ...toView(r, actions, us.data),
      registrations: scale.hasSkus
        ? (scale.perCountry[r.country_code]?.registrations ?? 0)
        : null,
      registrationRefs: scale.perCountry[r.country_code]?.refs ?? [],
      registrationLabel:
        countryByCode(r.country_code)?.rules.registrationLabel ??
        "Registration",
      guidance: countryByCode(r.country_code)?.rules.guidance ?? null,
    })),
    live: { us, ca },
    options: {
      impacts: IMPACTS,
    },
  };
}

// --- Write: RA edits (every write is audited) ----------------------------------

async function resolve(displayId: string, countryCode: string) {
  if (!countryByCode(countryCode))
    throw new ValidationError(`Unknown country ${countryCode}`);
  const change = await getChangeByDisplayId(displayId);
  await ensureCountryRows(change.id);
  const assessment = await getAssessment(change.id, countryCode);
  return { change, assessment };
}

export async function updateCountryAssessment(
  displayId: string,
  countryCode: string,
  patch: {
    impact?: string;
    resetToAi?: boolean;
    assessmentLevel?: string | null;
    rationale?: string | null;
    status?: string;
    plannedStart?: string | null;
    prepDays?: number | null;
    haApprovalDays?: number | null;
    notes?: string | null;
  },
) {
  const { change, assessment } = await resolve(displayId, countryCode);
  const { resetToAi, ...fields } = patch;
  const dbPatch: Record<string, unknown> = { ...fields };
  if (fields.impact !== undefined) dbPatch.impactSource = "manual";
  if (resetToAi) {
    const def = countryByCode(countryCode);
    if (!def?.aiMarket)
      throw new ValidationError(`${countryCode} is not assessed by the AI.`);
    dbPatch.impactSource = "none";
    delete dbPatch.impact;
  }
  await updateAssessment(assessment.id, dbPatch);
  await logAuditEvent({
    changeId: change.id,
    source: "country-assessment-updated",
    detail: {
      country: assessment.country_code,
      before: pick(assessment, Object.keys(fields)),
      patch,
      at: new Date().toISOString(),
    },
  });
  if (resetToAi) await syncCountryAssessments(change.id);
  return getCountryPlan(displayId);
}

function pick(row: CountryAssessmentRow, keys: string[]) {
  const map: Record<string, keyof CountryAssessmentRow> = {
    impact: "impact",
    assessmentLevel: "assessment_level",
    rationale: "rationale",
    status: "status",
    plannedStart: "planned_start",
    prepDays: "prep_days",
    haApprovalDays: "ha_approval_days",
    notes: "notes",
  };
  return Object.fromEntries(
    keys.filter((k) => map[k]).map((k) => [k, row[map[k]]]),
  );
}

/** Impacts RA may apply in bulk — only "nothing to file" outcomes. */
export const BULK_IMPACTS = ["No impact", "Internal action only"] as const;

/**
 * RA shortcut: every country still "Not assessed" gets the same decision
 * (e.g. "No impact") with one written rationale. Countries flagged
 * "Needs RA review" are never touched — they need a real review.
 */
export async function bulkSetNotAssessed(
  displayId: string,
  input: { impact: (typeof BULK_IMPACTS)[number]; rationale: string },
) {
  const change = await getChangeByDisplayId(displayId);
  await syncCountryAssessments(change.id);
  const countries = await setImpactForNotAssessed(
    change.id,
    input.impact,
    input.rationale.trim(),
  );
  if (countries.length) {
    await logAuditEvent({
      changeId: change.id,
      source: "country-assessment-bulk",
      detail: {
        countries,
        impact: input.impact,
        rationale: input.rationale.trim(),
        at: new Date().toISOString(),
      },
    });
  }
  return getCountryPlan(displayId);
}

export async function addCountryAction(
  displayId: string,
  countryCode: string,
  input: ActionInput & { title: string },
) {
  const { change, assessment } = await resolve(displayId, countryCode);
  const action = await insertAction(assessment.id, input, "manual");
  await logAuditEvent({
    changeId: change.id,
    source: "ra-action-added",
    detail: { country: assessment.country_code, action },
  });
  return getCountryPlan(displayId);
}

export async function updateCountryAction(
  displayId: string,
  countryCode: string,
  actionId: string,
  patch: ActionInput,
) {
  const { change, assessment } = await resolve(displayId, countryCode);
  const action = await updateAction(assessment.id, actionId, patch);
  await logAuditEvent({
    changeId: change.id,
    source: "ra-action-updated",
    detail: {
      country: assessment.country_code,
      actionId,
      patch,
      after: action,
    },
  });
  return getCountryPlan(displayId);
}

export async function removeCountryAction(
  displayId: string,
  countryCode: string,
  actionId: string,
) {
  const { change, assessment } = await resolve(displayId, countryCode);
  const action = await deleteAction(assessment.id, actionId);
  await logAuditEvent({
    changeId: change.id,
    source: "ra-action-deleted",
    detail: { country: assessment.country_code, action },
  });
  return getCountryPlan(displayId);
}

// --- Search ---------------------------------------------------------------------

export async function searchChangeRequests(filters: ChangeSearchFilters) {
  // Changes created before this feature have no country rows yet: create them so country filters work.
  for (const id of await changeIdsWithoutAssessments(100))
    await syncCountryAssessmentsSafely(id);

  const [{ rows, total }, options] = await Promise.all([
    searchChanges(filters),
    searchOptions(),
  ]);
  const order = COUNTRIES.map((c) => c.code);
  return {
    total,
    results: rows.map((r) => ({
      id: r.display_id ?? r.id,
      product: r.product_name,
      model: r.model,
      productLine: r.product_line,
      changeType: r.change_type,
      risk: r.risk ?? "Medium",
      status: r.status,
      owner: r.owner,
      plmRef: r.plm_ref,
      submitted: new Date(r.created_at).toISOString(),
      countries: (r.countries ?? []).sort(
        (a, b) => order.indexOf(a.country) - order.indexOf(b.country),
      ),
    })),
    options: {
      ...options,
      countries: COUNTRIES.map((c) => ({
        code: c.code,
        name: c.name,
        authority: c.authority,
      })),
      impacts: IMPACTS,
    },
  };
}

// --- Point 4: scale (SKUs × countries) ---------------------------------------------

async function lastEventAt(changeId: string, source: string) {
  const res = await query<{
    created_at: string;
    detail: Record<string, unknown>;
  }>(
    "SELECT created_at, detail FROM audit_log WHERE change_id = $1 AND source = $2 ORDER BY created_at DESC LIMIT 1",
    [changeId, source],
  );
  return res.rows[0] ?? null;
}

async function scaleSummary(
  changeId: string,
  productId: string,
  rows: CountryAssessmentRow[],
) {
  const [counts, stats, assessed, scoped] = await Promise.all([
    changeSkuCounts(changeId, productId),
    changeRegistrationStats(changeId),
    lastEventAt(changeId, "countries-assessed"),
    lastEventAt(changeId, "change-sku-scope"),
  ]);
  const perCountry: Record<string, { registrations: number; refs: string[] }> =
    {};
  const groups = new Map<string, Record<string, number>>();
  for (const s of stats) {
    const pc = (perCountry[s.country_code] ??= { registrations: 0, refs: [] });
    pc.registrations += s.n;
    pc.refs = [...pc.refs, ...(s.refs ?? [])].slice(0, 5);
    const g = s.variant_group ?? "Other";
    groups.set(g, {
      ...(groups.get(g) ?? {}),
      [s.country_code]: (groups.get(g)?.[s.country_code] ?? 0) + s.n,
    });
  }
  const impactOf = new Map(rows.map((r) => [r.country_code, r.impact]));
  const byImpact: Record<string, number> = {};
  let registrations = 0;
  for (const [code, v] of Object.entries(perCountry)) {
    registrations += v.registrations;
    const imp = impactOf.get(code) ?? "Not assessed";
    byImpact[imp] = (byImpact[imp] ?? 0) + v.registrations;
  }
  const hasSkus = (counts?.total ?? 0) > 0;
  return {
    hasSkus,
    skusTotal: counts?.total ?? 0,
    skusAffected: counts?.affected ?? 0,
    skusExcluded: counts?.excluded ?? 0,
    matchSource: counts?.source ?? null,
    matchedParts: counts?.parts ?? [],
    countries: rows.length,
    registrations,
    byImpact,
    perCountry,
    groups: [...groups.entries()]
      .map(([group, perCountry]) => ({ group, perCountry }))
      .sort((a, b) => a.group.localeCompare(b.group)),
    lastAssessed: assessed
      ? {
          at: new Date(assessed.created_at).toISOString(),
          durationMs: Number(assessed.detail.durationMs ?? 0),
          method: String(assessed.detail.method ?? "rules"),
        }
      : null,
    /** RA changed the SKU scope after the last bulk assessment. */
    scopeChangedSinceAssessment:
      !!scoped &&
      (!assessed ||
        new Date(scoped.created_at) > new Date(assessed.created_at)),
  };
}

/** One click: re-link SKUs and re-assess every non-manual country in bulk. */
export async function reassessAllCountries(displayId: string) {
  const change = await getChangeByDisplayId(displayId);
  await syncCountryAssessments(change.id);
  const result = await assessOtherCountries(change.id);
  if (!result)
    throw new ValidationError("Run the AI assessment of the change first.");
  await syncCountryAssessments(change.id);
  return getCountryPlan(displayId);
}

export async function getChangeSkus(displayId: string) {
  const change = await getChangeByDisplayId(displayId);
  await ensureScope(change.id, change.product_id);
  const rows = await listChangeSkus(change.id);
  return rows.map((r) => ({
    skuId: r.sku_id,
    skuCode: r.sku_code,
    name: r.name,
    group: r.variant_group,
    matchSource: r.match_source,
    matchedParts: r.matched_parts,
    excluded: r.excluded,
    countries: r.countries ?? [],
  }));
}

export async function setSkuInScope(
  displayId: string,
  skuId: string,
  inScope: boolean,
) {
  const change = await getChangeByDisplayId(displayId);
  if (!(await setChangeSkuExcluded(change.id, skuId, !inScope)))
    throw new NotFoundError("SKU is not linked to this change");
  await logAuditEvent({
    changeId: change.id,
    source: "change-sku-scope",
    detail: { skuId, inScope, at: new Date().toISOString() },
  });
  await syncCountryAssessments(change.id);
  return getChangeSkus(displayId);
}

/**
 * Makes sure the product has its variant SKUs and the change is linked to them
 * (older changes / first view). Returns true when the link was (re)built now.
 */
export async function ensureScope(
  changeId: string,
  productId: string,
): Promise<boolean> {
  if ((await ensureVariantSkus(productId)) === 0) return false;
  const counts = await changeSkuCounts(changeId, productId);
  if ((counts?.affected ?? 0) + (counts?.excluded ?? 0) > 0) return false;
  await refreshChangeSkus(changeId);
  return true;
}

/** Light summary for the progress line: part → SKUs → countries → registrations. */
export async function skuScopeSummary(changeId: string, productId: string) {
  await ensureScope(changeId, productId);
  const [counts, stats] = await Promise.all([
    changeSkuCounts(changeId, productId),
    changeRegistrationStats(changeId),
  ]);
  if (!counts || counts.total === 0) return null;
  const countries = new Set(stats.map((x) => x.country_code));
  return {
    skusTotal: counts.total,
    skusAffected: counts.affected,
    matchedParts: counts.parts ?? [],
    matchSource: counts.source,
    countries: countries.size,
    registrations: stats.reduce((n, x) => n + x.n, 0),
  };
}

/**
 * "Affected SKUs" for tab 1: which part changed → which SKUs use it → where they
 * are registered → what each country decided.
 */
export async function getSkuScope(displayId: string) {
  const change = await getChangeByDisplayId(displayId);
  if (await ensureScope(change.id, change.product_id))
    await syncCountryAssessments(change.id);
  const [counts, stats, skus, rows, bom] = await Promise.all([
    changeSkuCounts(change.id, change.product_id),
    changeRegistrationStats(change.id),
    listChangeSkus(change.id),
    listAssessments(change.id),
    listBom(change.product_id),
  ]);
  const regs = new Map<string, number>();
  for (const x of stats)
    regs.set(x.country_code, (regs.get(x.country_code) ?? 0) + x.n);
  const parts = counts?.parts ?? [];
  return {
    hasSkus: (counts?.total ?? 0) > 0,
    skusTotal: counts?.total ?? 0,
    skusAffected: counts?.affected ?? 0,
    skusExcluded: counts?.excluded ?? 0,
    matchSource: counts?.source ?? null,
    changedParts: parts.map((p) => ({
      partNumber: p,
      description: bom.find((b) => b.partNumber === p)?.description ?? null,
    })),
    registrations: [...regs.values()].reduce((a, b) => a + b, 0),
    countries: COUNTRIES.map((c) => {
      const row = rows.find((r) => r.country_code === c.code);
      return {
        code: c.code,
        name: c.name,
        authority: c.authority,
        registrations: regs.get(c.code) ?? 0,
        impact: row?.impact ?? "Not assessed",
      };
    }),
    skus: skus
      .filter((x) => !x.excluded)
      .map((x) => ({
        skuCode: x.sku_code,
        name: x.name,
        group: x.variant_group,
        matchedParts: x.matched_parts,
        countries: x.countries ?? [],
      })),
  };
}
