import { z } from "zod";

const LEVELS = ["High", "Medium", "Low"] as const;
const STATUSES = ["Pending", "In progress", "Not started", "Complete"] as const;

/** "high" / " HIGH " → "High". Leaves anything else untouched so the enum rejects it. */
const titleCase = (v: unknown) =>
  typeof v === "string"
    ? v.trim().charAt(0).toUpperCase() + v.trim().slice(1).toLowerCase()
    : v;

const level = z.preprocess(titleCase, z.enum(LEVELS));
/** Non-critical level (inside lists): fall back to Medium rather than failing the whole report. */
const softLevel = z.preprocess(titleCase, z.enum(LEVELS)).catch("Medium");

const status = z
  .preprocess((v) => {
    if (typeof v !== "string") return v;
    const hit = STATUSES.find(
      (s) => s.toLowerCase() === v.trim().toLowerCase(),
    );
    return hit ?? v;
  }, z.enum(STATUSES))
  .catch("Not started");

/** 0–100 score; accepts numeric strings, clamps out-of-range values. */
const score = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
  z
    .number()
    .finite()
    .transform((n) => Math.max(0, Math.min(100, Math.round(n)))),
);

const text = z.preprocess(
  (v) => (v === null || v === undefined ? "" : v),
  z.string(),
);
/** List of strings; non-strings are dropped, a missing list becomes []. */
const stringList = z
  .array(z.unknown())
  .transform((xs) =>
    xs.filter((x): x is string => typeof x === "string" && x.trim() !== ""),
  )
  .catch([]);

/** List of objects; items that don't fit `item` are dropped instead of failing the report. */
function objectList<T extends z.ZodTypeAny>(item: T) {
  return z
    .array(z.unknown())
    .transform((xs) =>
      xs.flatMap((x) => {
        const r = item.safeParse(x);
        return r.success ? [r.data as z.output<T>] : [];
      }),
    )
    .catch([]);
}

const yesNo = z
  .preprocess(
    (v) => {
      if (typeof v === "boolean") return v ? "Yes" : "No";
      if (typeof v !== "string") return v;
      const t = v.trim().toLowerCase();
      return t === "yes" ? "Yes" : t === "no" ? "No" : "Unclear";
    },
    z.enum(["Yes", "No", "Unclear"]),
  )
  .catch("Unclear");

const DECISIONS = [
  "Submission required",
  "Notification required",
  "No submission — document to file",
  "Needs RA review",
] as const;

/** Maps the model's wording onto the four decisions; anything unclear → "Needs RA review". */
const submissionDecision = z
  .preprocess((v) => {
    if (typeof v !== "string") return v;
    const t = v.trim().toLowerCase();
    const exact = DECISIONS.find((d) => d.toLowerCase() === t);
    if (exact) return exact;
    if (/review|unclear|uncertain|undetermined/.test(t))
      return "Needs RA review";
    if (/notif/.test(t)) return "Notification required";
    if (/^no\b|not required|letter to file|document to file/.test(t))
      return "No submission — document to file";
    if (/required|new 510|submit/.test(t)) return "Submission required";
    return v;
  }, z.enum(DECISIONS))
  .catch("Needs RA review");

export const REQUIREMENT_STATUSES = [
  "On file",
  "Missing",
  "Needs check",
] as const;

/** Status of an "always required" item; anything unrecognised → "Needs check". */
const requirementStatus = z
  .preprocess((v) => {
    if (typeof v !== "string") return v;
    const t = v.trim().toLowerCase();
    if (/^on file|present|available|exists/.test(t)) return "On file";
    if (/missing|absent|not on file|none/.test(t)) return "Missing";
    return "Needs check";
  }, z.enum(REQUIREMENT_STATUSES))
  .catch("Needs check");

export const impactPayloadSchema = z.object({
  // Required: without these the report is meaningless → retry.
  impactScore: score,
  impactLevel: level,
  aiConfidence: score,
  analysisSummary: z.string().min(1),

  // Optional / repairable.
  changeTitle: text.optional(),
  changeCategory: text.optional(),
  aiInsight: text.default(""),
  categoryImpacts: objectList(
    z.object({
      name: z.string(),
      level: softLevel,
      facts: objectList(z.object({ label: text, value: text })),
    }),
  ),
  authorities: objectList(
    z.object({
      authority: z.string(),
      region: text,
      impact: softLevel,
      action: text,
      status,
    }),
  ),
  requiredActivities: stringList,
  missingDocuments: stringList,
  complianceRisks: stringList,
  topRisks: objectList(z.object({ name: z.string(), severity: softLevel })),
  immediateActions: stringList,
  regulatoryActions: stringList,
  effortEstimate: objectList(
    z.object({ task: z.string(), owner: text, duration: text }),
  ),
  standardsFlags: objectList(z.object({ standard: z.string(), reason: text })),
  citedSources: stringList,

  // Governance sections. Optional so a model slip here never fails the whole report.
  regulatoryDecisions: objectList(
    z.object({
      authority: z.string(),
      region: text,
      decision: submissionDecision,
      pathway: text,
      rationale: text,
      decisionPath: objectList(
        z.object({ question: z.string(), answer: yesNo, note: text }),
      ),
      // Compliance table row 2: what to document when no submission/notification is needed.
      ifNoSubmission: z
        .object({ documentType: text, mustInclude: stringList })
        .optional()
        .catch(undefined),
      // Compliance table row 3: work required for any change, whatever the verdict.
      alwaysRequired: objectList(
        z.object({
          item: z.string(),
          requirement: text,
          status: requirementStatus,
          evidence: text,
        }),
      ),
    }),
  ),
  riskImpact: z
    .object({
      summary: text,
      hazards: objectList(
        z.object({
          id: text,
          description: text,
          currentRisk: text,
          postChangeRisk: text,
          riskControlAffected: yesNo,
          notes: text,
        }),
      ),
      newHazards: stringList,
      riskFileUpdateRequired: yesNo,
    })
    .optional()
    .catch(undefined),
  affectedItems: z
    .object({
      bomLines: objectList(
        z.object({ partNumber: z.string(), description: text, change: text }),
      ),
      documents: objectList(
        z.object({ name: z.string(), type: text, action: text }),
      ),
      certificates: objectList(
        z.object({
          certType: text,
          certNumber: text,
          authority: text,
          action: text,
        }),
      ),
    })
    .optional()
    .catch(undefined),
});

export type LlmImpactPayload = z.output<typeof impactPayloadSchema>;

export type ParseResult =
  | { ok: true; data: LlmImpactPayload }
  | { ok: false; error: string };

/** JSON.parse + schema check, with a short human-readable error for the retry prompt / logs. */
export function parseImpactPayload(raw: string): ParseResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      error: `Response was not valid JSON (${err instanceof Error ? err.message : String(err)})`,
    };
  }
  const result = impactPayloadSchema.safeParse(json);
  if (result.success) return { ok: true, data: result.data };
  const issues = result.error.issues
    .slice(0, 8)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
  return {
    ok: false,
    error: `Response did not match the required shape — ${issues}`,
  };
}
