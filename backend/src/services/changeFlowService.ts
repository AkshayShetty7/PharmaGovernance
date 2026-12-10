import {
  ANALYSING,
  ANALYSIS_FAILED,
  getChangeByDisplayId,
} from "../repository/changeRepository.js";
import { hasReportForChange } from "../repository/reportRepository.js";
import { getNoticeForChange } from "../repository/plmRepository.js";
import {
  listActionsForChange,
  listAssessments,
} from "../repository/countryAssessmentRepository.js";
import {
  skuScopeSummary,
  syncCountryAssessments,
} from "./countryAssessmentService.js";
import { listSubmissions } from "./submissionService.js";
import { SOURCE_LABELS } from "../plm/plmConnector.js";

export type FlowStepStatus =
  | "done"
  | "active"
  | "waiting"
  | "pending"
  | "failed"
  | "skipped";

export interface FlowStep {
  key: "plm" | "assessment" | "countries" | "actions" | "documents" | "ready";
  label: string;
  status: FlowStepStatus;
  detail: string;
  path: string;
}

const UNDECIDED = new Set(["Not assessed", "Needs RA review"]);
const CLOSED = new Set(["Complete", "Not needed"]);
const fmt = (d: string | Date) => new Date(d).toISOString().slice(0, 10);

const SHORT_IMPACT: Record<string, string> = {
  "Filing required": "filing required",
  "Notification required": "notification required",
  "Internal action only": "internal action only",
  "Needs RA review": "needs RA review",
  "No impact": "no impact",
  "Not assessed": "not assessed",
};

function countrySummary(
  countries: { country_code: string; impact: string; impact_source: string }[],
): string {
  const order = [
    "Filing required",
    "Notification required",
    "Needs RA review",
    "Internal action only",
    "No impact",
    "Not assessed",
  ];
  const by = new Map<string, string[]>();
  for (const c of countries)
    by.set(c.impact, [...(by.get(c.impact) ?? []), c.country_code]);
  return [...by.entries()]
    .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
    .map(
      ([impact, codes]) =>
        `${codes.join(", ")} ${impact === "Not assessed" ? "waiting for RA" : (SHORT_IMPACT[impact] ?? impact)}`,
    )
    .join(" · ");
}

export async function getChangeFlow(displayId: string) {
  const change = await getChangeByDisplayId(displayId);
  const id = change.display_id ?? change.id;
  const [notice, hasReport] = await Promise.all([
    getNoticeForChange(change.id),
    hasReportForChange(change.id),
  ]);
  const analysing = change.status === ANALYSING;
  const steps: FlowStep[] = [];

  // 1. PLM change notice
  steps.push(
    notice
      ? {
          key: "plm",
          label: "PLM notice",
          status: "done",
          detail: `${notice.external_id} from ${SOURCE_LABELS[notice.source] ?? notice.source}, received ${fmt(notice.received_at)}`,
          path: "product-knowledge",
        }
      : {
          key: "plm",
          label: "PLM notice",
          status: "skipped",
          detail: "Entered manually — no PLM notice",
          path: "product-knowledge",
        },
  );

  // 2. AI assessment
  steps.push({
    key: "assessment",
    label: "AI assessment",
    status: analysing
      ? "active"
      : hasReport
        ? "done"
        : change.status === ANALYSIS_FAILED
          ? "failed"
          : "pending",
    detail: analysing
      ? hasReport
        ? "Re-assessing…"
        : "Assessing…"
      : hasReport
        ? "Impact assessed against FDA and EU MDR"
        : (change.analysis_error ?? "Not started"),
    path: "ai-impact",
  });

  if (!hasReport) {
    const scope = await skuScopeSummary(change.id, change.product_id).catch(
      () => null,
    );
    steps.push(
      {
        key: "countries",
        label: "Country impact",
        status: "pending",
        detail: "Waits for the AI assessment",
        path: "countries",
      },
      {
        key: "actions",
        label: "Action plan",
        status: "pending",
        detail: "Waits for the AI assessment",
        path: "countries",
      },
      {
        key: "documents",
        label: "Documents",
        status: "pending",
        detail: "Waits for the AI assessment",
        path: "report",
      },
      {
        key: "ready",
        label: "Ready to submit",
        status: "pending",
        detail: "",
        path: "report",
      },
    );
    return { changeId: id, steps, scope };
  }

  // 3. Country impact
  await syncCountryAssessments(change.id);
  const [countries, actions, submissions] = await Promise.all([
    listAssessments(change.id),
    listActionsForChange(change.id),
    listSubmissions(id),
  ]);
  const decided = countries.filter((c) => !UNDECIDED.has(c.impact)).length;
  const countriesDone = decided === countries.length;
  steps.push({
    key: "countries",
    label: "Country impact",
    status: countriesDone ? "done" : "waiting",
    detail: countriesDone
      ? `All ${countries.length} countries decided`
      : countrySummary(countries),
    path: "countries",
  });

  // 4. Action plan
  const closed = actions.filter((a) => CLOSED.has(a.status)).length;
  const actionsDone = actions.length > 0 && closed === actions.length;
  steps.push({
    key: "actions",
    label: "Action plan",
    status:
      actions.length === 0
        ? countriesDone
          ? "done"
          : "pending"
        : actionsDone
          ? "done"
          : "waiting",
    detail:
      actions.length === 0
        ? countriesDone
          ? "No actions needed"
          : "No actions yet"
        : actionsDone
          ? `All ${actions.length} actions done`
          : `${closed} of ${actions.length} done — waiting for RA / owners`,
    path: "countries",
  });

  // 5. Documents for the authorities (US 510(k)/PMA, EU notification)
  const drafted = submissions.filter((s) => s.content).length;
  steps.push({
    key: "documents",
    label: "Documents",
    status:
      submissions.length === 0 || drafted === submissions.length
        ? "done"
        : "waiting",
    detail:
      submissions.length === 0
        ? "No authority documents needed (FDA / EU)"
        : `${drafted} of ${submissions.length} drafted (${submissions.map((s) => s.docType).join(", ")})`,
    path: "report",
  });

  // 6. Ready to submit
  const submitted = submissions.filter((s) => s.submitted).length;
  const ready =
    submissions.length > 0
      ? submitted === submissions.length
      : countriesDone && (actions.length === 0 || actionsDone);
  steps.push({
    key: "ready",
    label: submissions.length ? "Submitted" : "Closed",
    status: ready
      ? "done"
      : submissions.length && drafted === submissions.length
        ? "waiting"
        : "pending",
    detail: submissions.length
      ? `${submitted} of ${submissions.length} recorded as submitted`
      : ready
        ? "No submission needed — documented internally"
        : "Close once countries and actions are done",
    path: "report",
  });

  const scope = await skuScopeSummary(change.id, change.product_id).catch(
    () => null,
  );
  return { changeId: id, steps, scope };
}
