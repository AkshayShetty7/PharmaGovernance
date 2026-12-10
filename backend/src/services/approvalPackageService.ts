import { getChangeByDisplayId } from "../repository/changeRepository.js";
import {
  listActionsForChange,
  listAssessments,
} from "../repository/countryAssessmentRepository.js";
import { COUNTRIES } from "../utils/countries.js";
import { listSubmissions } from "./submissionService.js";
import { listGeneratedDocuments } from "./documentGenerationService.js";
import { registrationsByCountry } from "./bulkCountryAssessment.js";
import { ensureScope } from "./countryAssessmentService.js";
import { listChangeSkus } from "../repository/skuRepository.js";

const SEND_RULE: Record<
  string,
  { to: "all" | "non-us" | "eu-style" | "internal"; note?: string }
> = {
  rmf: { to: "all" },
  "td-summary": { to: "non-us" },
  cer: { to: "eu-style" },
  cep: { to: "eu-style" },
  "pmcf-plan": { to: "eu-style" },
  sscp: { to: "eu-style" },
  "lit-protocol": {
    to: "internal",
    note: "Annex of the CER — not sent on its own",
  },
  "lit-report": {
    to: "internal",
    note: "Annex of the CER — not sent on its own",
  },
  "pms-plan": {
    to: "internal",
    note: "Updated in the technical documentation, not sent with the change",
  },
  "pms-report": {
    to: "internal",
    note: "Periodic report — next regular cycle",
  },
  psur: { to: "internal", note: "Periodic report — next regular cycle" },
  "pmcf-report": {
    to: "internal",
    note: "Periodic report — next regular cycle",
  },
};
const EU_STYLE = new Set(["EU", "UK", "CH"]);

const NEEDS_SUBMISSION = ["Filing required", "Notification required"];

const REVIEW_BY_CHANGE_TYPE: Record<string, string[]> = {
  Supplier: [
    "Bill of materials",
    "Supplier controls / purchasing records",
    "Risk management file",
    "Design verification & validation",
    "Electrical safety & EMC report (if powered)",
  ],
  Material: [
    "Bill of materials",
    "Biocompatibility evaluation",
    "Risk management file",
    "Design verification & validation",
    "Labeling (if the material is listed)",
  ],
  Design: [
    "Design specification",
    "Risk management file",
    "Design verification & validation",
    "Usability engineering file",
    "Instructions for use",
  ],
  Software: [
    "Software documentation",
    "Cybersecurity documentation",
    "Risk management file",
    "Design verification & validation",
    "Instructions for use",
  ],
  Labeling: ["Labeling", "Instructions for use", "UDI records"],
  Packaging: [
    "Packaging / shelf-life validation",
    "Labeling",
    "Sterilization validation (if sterile)",
  ],
  Manufacturing: [
    "Process validation",
    "Device master record",
    "Risk management file",
  ],
  Other: [
    "Bill of materials",
    "Risk management file",
    "Design verification & validation",
  ],
};

export type DocStatus = "not-started" | "draft" | "submitted" | "out-of-date";

export interface ApprovalSubmission {
  country: string;
  countryName: string;
  authority: string;
  impact: string;
  pathway: string | null;
  registrations: number;
  document: {
    title: string;
    status: DocStatus;
    where: "regulatory-impact" | "country-plan";
    reference: string | null;
  };
  actions: {
    title: string;
    type: string | null;
    status: string;
    dueDate: string | null;
  }[];
}

export async function getApprovalPackage(displayId: string) {
  const change = await getChangeByDisplayId(displayId);
  await ensureScope(change.id, change.product_id).catch(() => false);
  const [rows, actions, submissions, generated, regs] = await Promise.all([
    listAssessments(change.id),
    listActionsForChange(change.id),
    listSubmissions(displayId).catch(() => []),
    listGeneratedDocuments(displayId).catch(() => null),
    registrationsByCountry(change.id, change.product_id).catch(() => null),
  ]);

  const submissions_: ApprovalSubmission[] = [];
  const internalOnly: { country: string; authority: string }[] = [];
  const noImpact: string[] = [];
  const notDecided: { country: string; authority: string }[] = [];

  for (const r of rows) {
    const def = COUNTRIES.find((c) => c.code === r.country_code);
    const registrations = regs?.get(r.country_code) ?? 0;
    if (regs && registrations === 0 && r.impact === "Not assessed") continue; // not sold there
    if (NEEDS_SUBMISSION.includes(r.impact)) {
      const market = def?.aiMarket;
      const sub = market
        ? submissions.find((s) => s.market === market)
        : undefined;
      const status: DocStatus = sub?.submitted
        ? "submitted"
        : sub?.versions.length
          ? "draft"
          : "not-started";
      submissions_.push({
        country: r.country_code,
        countryName: def?.name ?? r.country_code,
        authority: r.authority,
        impact: r.impact,
        pathway: r.pathway,
        registrations,
        document: {
          title:
            sub?.title ??
            `${r.impact === "Filing required" ? "Change filing" : "Change notification"} to ${r.authority}${r.pathway ? ` — ${r.pathway}` : ""}`,
          status,
          where: sub ? "regulatory-impact" : "country-plan",
          reference: sub?.submitted?.reference ?? null,
        },
        actions: actions
          .filter((a) => a.assessment_id === r.id)
          .map((a) => ({
            title: a.title,
            type: a.action_type,
            status: a.status,
            dueDate: a.due_date,
          })),
      });
    } else if (r.impact === "Internal action only")
      internalOnly.push({ country: r.country_code, authority: r.authority });
    else if (r.impact === "No impact") noImpact.push(r.country_code);
    else notDecided.push({ country: r.country_code, authority: r.authority });
  }

  // Supporting documents the change needs (from Generated Documents: "recommended" for this change)
  const supporting = (generated?.documents ?? [])
    .filter((d) => d.level === "recommended")
    .map((d) => ({
      type: d.type,
      code: d.code,
      title: d.title,
      reason: d.recommendedReason,
      status: (d.outOfDate
        ? "out-of-date"
        : d.status === "draft"
          ? "draft"
          : d.status === "not-generated"
            ? "not-started"
            : d.status) as DocStatus | "queued" | "running" | "failed",
    }));

  // ---- The 12 generated document types: which need approval for this change ----
  const skus = (await listChangeSkus(change.id).catch(() => [])).filter(
    (x) => !x.excluded,
  );
  const skusIn = (countries: Set<string>) =>
    skus.filter((x) => (x.countries ?? []).some((c) => countries.has(c)))
      .length;
  const docs = (generated?.documents ?? []).map((d) => {
    const rule = SEND_RULE[d.type] ?? { to: "internal" as const };
    const targets =
      rule.to === "internal"
        ? []
        : submissions_.filter(
            (s) =>
              rule.to === "all" ||
              (rule.to === "non-us"
                ? s.country !== "US"
                : EU_STYLE.has(s.country)),
          );
    const status = (
      d.outOfDate
        ? "out-of-date"
        : d.status === "not-generated"
          ? "not-started"
          : d.status
    ) as DocStatus | "queued" | "running" | "failed";
    const group: "approval" | "internal" | "not-needed" =
      d.level !== "recommended"
        ? "not-needed"
        : targets.length
          ? "approval"
          : "internal";
    return {
      type: d.type,
      code: d.code,
      title: d.title,
      group,
      status,
      authorities: group === "approval" ? targets.map((t) => t.authority) : [],
      countries: group === "approval" ? targets.map((t) => t.country) : [],
      skus:
        group === "approval"
          ? skusIn(new Set(targets.map((t) => t.country)))
          : 0,
      reason:
        group === "not-needed"
          ? (d.levelReason ??
            (d.level === "not-applicable"
              ? "Not required for this device"
              : "Not affected by this change"))
          : group === "internal"
            ? (rule.note ??
              (submissions_.length
                ? "No authority that needs a filing takes this document"
                : "No country needs a filing or notification"))
            : d.recommendedReason,
    };
  });

  // ---- Per affected SKU: which of those documents it needs, and for which authority ----
  const approvalDocs = docs.filter((d) => d.group === "approval");
  const authorityOf = new Map(
    submissions_.map((x) => [x.country, x.authority]),
  );
  const skuList = skus
    .map((x) => {
      const countries = x.countries ?? [];
      const needs = approvalDocs
        .map((d) => ({
          code: d.code,
          type: d.type,
          title: d.title,
          status: d.status,
          countries: d.countries.filter((c) => countries.includes(c)),
        }))
        .filter((d) => d.countries.length);
      const filing = countries.filter((c) => authorityOf.has(c));
      return {
        skuCode: x.sku_code,
        name: x.name,
        countries,
        authorities: filing.map((c) => authorityOf.get(c)!),
        documents: needs.map((d) => ({
          code: d.code,
          type: d.type,
          title: d.title,
          status: d.status,
          countries: d.countries,
        })),
        note: needs.length
          ? null
          : filing.length
            ? "Filing needed, but none of the 12 documents goes with it"
            : "Internal update only — nothing to submit",
      };
    })
    .sort(
      (a, b) =>
        b.documents.length - a.documents.length ||
        a.skuCode.localeCompare(b.skuCode),
    );

  const done = submissions_.filter(
    (s) => s.document.status === "submitted",
  ).length;
  return {
    changeId: change.display_id ?? change.id,
    changeType: change.change_type,
    ready: rows.some((r) => r.impact !== "Not assessed"),
    summary: {
      submissions: submissions_.length,
      submitted: done,
      authorities: [...new Set(submissions_.map((s) => s.authority))].length,
      supporting: supporting.length,
    },
    submissions: submissions_,
    documents: docs,
    skus: skuList,
    documentCounts: {
      total: docs.length,
      approval: docs.filter((d) => d.group === "approval").length,
      internal: docs.filter((d) => d.group === "internal").length,
      notNeeded: docs.filter((d) => d.group === "not-needed").length,
    },
    supporting,
    reviewDocs:
      REVIEW_BY_CHANGE_TYPE[change.change_type] ?? REVIEW_BY_CHANGE_TYPE.Other,
    internalOnly,
    noImpact,
    notDecided,
  };
}
