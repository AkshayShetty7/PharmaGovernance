import type { BlockKey } from "./contentBlocks.js";
import type { ChangeRequestDetail, Product } from "../types.js";

export type DocGroup =
  | "Clinical evaluation"
  | "Technical documentation"
  | "Risk management"
  | "Post-market";

export type Section =
  | { heading: string; block: BlockKey }
  | { heading: string; ai: string };

export interface DocTemplate {
  type: string;
  code: string;
  title: string;
  group: DocGroup;
  regulation: string;
  purpose: string;
  sections: Section[];
  recommend: (ctx: RecommendContext) => string | null;
  notApplicable: (product: Product) => string | null;
}

export type DocLevel = "recommended" | "optional" | "not-applicable";

export function docLevel(
  t: DocTemplate,
  product: Product,
  report: ChangeRequestDetail | null,
): { level: DocLevel; reason: string | null } {
  const na = t.notApplicable(product);
  if (na) return { level: "not-applicable", reason: na };
  const rec = report ? t.recommend({ report, product }) : null;
  return rec
    ? { level: "recommended", reason: rec }
    : { level: "optional", reason: null };
}

export interface RecommendContext {
  report: ChangeRequestDetail;
  product: Product;
}

// --- recommendation helpers -----------------------------------------------------

const euInScope = (c: RecommendContext) =>
  (c.report.targetMarkets ?? ["US", "EU"]).includes("EU") &&
  /\bEU\b/i.test(
    `${c.product.markets} ${(c.report.targetMarkets ?? []).join(" ")}`,
  );
const euDecision = (c: RecommendContext) =>
  (c.report.regulatoryDecisions ?? []).find((d) =>
    /MDR|EU|notified/i.test(`${d.authority} ${d.region}`),
  );
const notLow = (c: RecommendContext) => c.report.impactLevel !== "Low";
const touchesClinical = (c: RecommendContext) =>
  notLow(c) ||
  /Submission|Notification/.test(euDecision(c)?.decision ?? "") ||
  (c.report.riskImpact?.hazards.length ?? 0) > 0;
const riskUpdate = (c: RecommendContext) =>
  c.report.riskImpact?.riskFileUpdateRequired === "Yes" ||
  c.report.riskImpact?.riskFileUpdateRequired === "Unclear" ||
  (c.report.riskImpact?.hazards.length ?? 0) > 0 ||
  (c.report.riskImpact?.newHazards.length ?? 0) > 0;
const classText = (p: Product) =>
  `${p.riskClass} ${p.currentClassification ?? ""}`;
const isClassIII = (p: Product) => /\bIII\b|implant/i.test(classText(p));
const isClassI = (p: Product) =>
  /class\s*I\b(?!I)/i.test(classText(p)) &&
  !/class\s*I{2,3}|IIa|IIb/i.test(classText(p));
const classIII = (c: RecommendContext) => isClassIII(c.product);
const classI = (c: RecommendContext) => isClassI(c.product);

// --- applicability (per device, from the regulation) ---------------------------------
const soldInEu = (p: Product) => /\bEU\b|europe/i.test(p.markets ?? "");
const EU_ONLY = (p: Product) =>
  soldInEu(p)
    ? null
    : "EU MDR document — the product is not marketed in the EU";
const always = () => null;

// --- shared section lists -----------------------------------------------------------

const DEVICE: Section[] = [
  { heading: "Device identification", block: "identification" },
  { heading: "Device description", block: "device_description" },
  { heading: "Intended purpose", block: "intended_use" },
  { heading: "Intended users and use environment", block: "users_environment" },
  { heading: "Classification", block: "classification" },
];

const CHANGE: Section[] = [
  { heading: "Change that triggered this update", block: "change_description" },
  {
    heading: "Regulatory assessment of the change",
    block: "change_assessment",
  },
];

export const TEMPLATES: DocTemplate[] = [
  // ---------------- Clinical evaluation ----------------
  {
    type: "cep",
    code: "CEP",
    title: "Clinical Evaluation Plan",
    group: "Clinical evaluation",
    regulation: "EU MDR Art. 61, Annex XIV Part A; MDCG 2020-13",
    purpose:
      "How clinical evidence will be identified, appraised and analysed to show safety and performance.",
    sections: [
      {
        heading: "Purpose and scope of the plan",
        ai: "State the purpose and scope, including that it is updated because of the change described below.",
      },
      ...DEVICE,
      ...CHANGE,
      {
        heading:
          "General safety and performance requirements needing clinical data",
        ai: "List the Annex I GSPRs that need clinical evidence for this device and change (only those the facts support), as a table: GSPR | why clinical data is needed.",
      },
      {
        heading: "Clinical benefits and outcome parameters",
        ai: "Describe intended clinical benefits and measurable outcome parameters. Use placeholders where not in the facts.",
      },
      {
        heading: "Method: sources of clinical data",
        ai: "Describe planned sources: clinical investigations, literature (refer to the Literature Search Protocol), PMS/PMCF data, equivalence (only if justified).",
      },
      {
        heading: "Acceptance criteria and benefit-risk",
        ai: "Describe how benefit-risk acceptability will be judged against the state of the art; placeholders for criteria values.",
      },
      {
        heading: "Post-market clinical follow-up",
        ai: "Outline how PMCF will address residual uncertainties created by the change.",
      },
      {
        heading: "Responsibilities and schedule",
        ai: "Roles and timeline as placeholders.",
      },
    ],
    notApplicable: EU_ONLY,
    recommend: (c) =>
      euInScope(c) && touchesClinical(c)
        ? "EU in scope and the change may affect safety or performance"
        : null,
  },
  {
    type: "cer",
    code: "CER",
    title: "Clinical Evaluation Report",
    group: "Clinical evaluation",
    regulation: "EU MDR Art. 61, Annex XIV Part A; MDCG 2020-13",
    purpose:
      "Result of the clinical evaluation: evidence, benefit-risk conclusion, impact of the change.",
    sections: [
      {
        heading: "Executive summary",
        ai: "Summarise scope, the change, the evidence available and the conclusion — conditional on the evidence still to be completed.",
      },
      ...DEVICE,
      ...CHANGE,
      {
        heading: "State of the art",
        ai: "Describe what must be covered for the state of the art (alternative treatments, standards, similar devices). Do not invent literature; use placeholders for references.",
      },
      {
        heading: "Post-market data on similar devices",
        block: "post_market_similar",
      },
      {
        heading: "Clinical data for the device",
        ai: "Summarise clinical data sources available per the facts; every study, result or number not in the facts must be a placeholder.",
      },
      { heading: "Risk impact of the change", block: "risk_impact" },
      {
        heading: "Benefit-risk determination",
        ai: "Discuss benefit-risk for the changed device based on the risk impact and post-market data above, conditional where evidence is missing.",
      },
      {
        heading: "Conclusions and PMCF needs",
        ai: "Conclusion on conformity with the relevant GSPRs (conditional) and any PMCF actions.",
      },
      { heading: "Evidence still required", block: "open_work" },
    ],
    notApplicable: EU_ONLY,
    recommend: (c) =>
      euInScope(c) && touchesClinical(c)
        ? "EU in scope and the change may affect safety or performance"
        : null,
  },
  {
    type: "lit-protocol",
    code: "LRP",
    title: "Literature Review Protocol",
    group: "Clinical evaluation",
    regulation: "EU MDR Annex XIV; MDCG 2020-13",
    purpose: "Plan for the systematic literature search that feeds the CER.",
    sections: [
      {
        heading: "Objective",
        ai: "Objective of the literature search for this device and change.",
      },
      { heading: "Device description", block: "device_description" },
      { heading: "Intended purpose", block: "intended_use" },
      {
        heading: "Search questions (PICO)",
        ai: "Population, intervention, comparator, outcomes as a table; derived only from the facts.",
      },
      {
        heading: "Databases and search terms",
        ai: "Suggested databases (e.g. PubMed/MEDLINE, Embase, Cochrane) and draft search strings built from the device terms; mark as to be validated by RA.",
      },
      {
        heading: "Selection criteria",
        ai: "Inclusion / exclusion criteria and date range as a table.",
      },
      {
        heading: "Appraisal method",
        ai: "How relevance and quality of articles will be appraised.",
      },
    ],
    notApplicable: EU_ONLY,
    recommend: (c) =>
      euInScope(c) && touchesClinical(c) ? "Supports the CER update" : null,
  },
  {
    type: "lit-report",
    code: "LRR",
    title: "Literature Review Report",
    group: "Clinical evaluation",
    regulation: "EU MDR Annex XIV; MDCG 2020-13",
    purpose: "Results of the literature search; input to the CER.",
    sections: [
      {
        heading: "Summary",
        ai: "State that the search is to be executed per the protocol; results are placeholders until then.",
      },
      { heading: "Device description", block: "device_description" },
      {
        heading: "Search execution",
        ai: "Table of databases, dates, hits — all values as placeholders.",
      },
      {
        heading: "Selected articles and appraisal",
        ai: "Table structure for selected articles with placeholder rows. Never invent references.",
      },
      {
        heading: "Findings relevant to the change",
        ai: "What the findings need to address given the change and its risk impact; placeholders for the findings themselves.",
      },
    ],
    notApplicable: EU_ONLY,
    recommend: () => null,
  },
  {
    type: "sscp",
    code: "SSCP",
    title: "Summary of Safety and Clinical Performance",
    group: "Clinical evaluation",
    regulation: "EU MDR Art. 32; MDCG 2019-9",
    purpose:
      "Public summary for implantable and Class III devices, for patients and professionals.",
    sections: [
      { heading: "Device identification", block: "identification" },
      { heading: "Intended purpose", block: "intended_use" },
      { heading: "Device description", block: "device_description" },
      {
        heading: "Risks and warnings",
        ai: "Residual risks and warnings in plain language, based only on the risk facts.",
      },
      {
        heading: "Summary of clinical evaluation and PMCF",
        ai: "Summary referring to the CER; placeholders for results.",
      },
      {
        heading: "Possible diagnostic or therapeutic alternatives",
        ai: "Placeholder-based outline.",
      },
      {
        heading: "Suggested profile and training for users",
        block: "users_environment",
      },
      {
        heading: "Summary for patients (plain language)",
        ai: "Short plain-language summary of what the device does and its main risks.",
      },
      { heading: "Revision reason", block: "change_description" },
    ],
    notApplicable: (p) =>
      EU_ONLY(p) ??
      (isClassIII(p)
        ? null
        : "SSCP is only required for implantable and Class III devices (MDR Art. 32)"),
    recommend: (c) =>
      euInScope(c) && classIII(c)
        ? "Class III / implantable device in the EU"
        : null,
  },

  // ---------------- Technical documentation ----------------
  {
    type: "td-summary",
    code: "TD",
    title: "Technical Documentation Summary",
    group: "Technical documentation",
    regulation: "EU MDR Annex II and III",
    purpose:
      "Structured overview of the technical file and what the change updates in it.",
    sections: [
      ...DEVICE,
      { heading: "Software", block: "software" },
      {
        heading: "Design and manufacturing information — key components",
        block: "components",
      },
      { heading: "Certificates and approvals", block: "certificates" },
      {
        heading: "General safety and performance requirements",
        ai: "Table: GSPR group | how conformity is shown | evidence document — only what the facts support, placeholders otherwise.",
      },
      {
        heading: "Benefit-risk analysis and risk management",
        block: "risk_impact",
      },
      {
        heading: "Product verification and validation",
        ai: "Planned / completed V&V relevant to the change; results as placeholders unless in the facts.",
      },
      {
        heading: "Post-market surveillance",
        ai: "Reference to the PMS plan and how the change is monitored.",
      },
      ...CHANGE,
      { heading: "Items affected by the change", block: "affected_items" },
      { heading: "Open actions", block: "open_work" },
    ],
    notApplicable: EU_ONLY,
    recommend: (c) =>
      (c.report.affectedItems &&
        (c.report.affectedItems.bomLines.length ||
          c.report.affectedItems.documents.length)) ||
      notLow(c)
        ? "The change affects the technical documentation"
        : null,
  },

  // ---------------- Risk management ----------------
  {
    type: "rmf",
    code: "RMF",
    title: "Risk Management File — change update",
    group: "Risk management",
    regulation: "ISO 14971:2019; EU MDR Annex I §3",
    purpose:
      "Risk analysis, evaluation and control for the change, and the updated residual risk.",
    sections: [
      {
        heading: "Scope",
        ai: "Scope of this risk management update and the change that triggered it.",
      },
      { heading: "Device description", block: "device_description" },
      {
        heading: "Intended use and reasonably foreseeable misuse",
        block: "intended_use",
      },
      {
        heading: "Characteristics related to safety",
        ai: "Safety-related characteristics (ISO/TR 24971 style) affected by the change, from the facts only.",
      },
      { heading: "Key components affected", block: "affected_items" },
      { heading: "Hazard analysis for the change", block: "risk_impact" },
      {
        heading: "Risk evaluation",
        ai: "Evaluate each affected hazard against the acceptability criteria; ratings not in the facts must be placeholders.",
      },
      {
        heading: "Risk control measures and verification",
        ai: "Risk controls (inherent safety, protective measures, information for safety) for each hazard, and how their effectiveness will be verified.",
      },
      {
        heading: "Residual risk and overall benefit-risk",
        ai: "Residual risk statement, conditional on verification.",
      },
      {
        heading: "Production and post-production information",
        block: "post_market_similar",
      },
      { heading: "Actions still required", block: "open_work" },
    ],
    notApplicable: always,
    recommend: (c) =>
      riskUpdate(c) ? "The assessment says the risk file needs updating" : null,
  },

  // ---------------- Post-market ----------------
  {
    type: "pms-plan",
    code: "PMS-P",
    title: "Post-Market Surveillance Plan",
    group: "Post-market",
    regulation: "EU MDR Art. 84, Annex III",
    purpose:
      "How post-market data is collected and analysed, including for the changed device.",
    sections: [
      { heading: "Device identification", block: "identification" },
      { heading: "Device description", block: "device_description" },
      { heading: "Change being monitored", block: "change_description" },
      {
        heading: "Data sources",
        ai: "Complaints, vigilance, trend reporting, literature, registries, public databases such as FDA MAUDE; responsibilities as placeholders.",
      },
      {
        heading: "Indicators and thresholds",
        ai: "Safety/performance indicators relevant to the change and its hazards, with threshold values as placeholders.",
      },
      { heading: "Hazards to monitor", block: "risk_impact" },
      {
        heading: "Reporting and CAPA",
        ai: "How findings feed CAPA, risk management and the clinical evaluation; reporting frequency (PSUR/PMSR).",
      },
    ],
    notApplicable: always,
    recommend: (c) =>
      notLow(c) ? "The PMS plan should cover the changed risks" : null,
  },
  {
    type: "pms-report",
    code: "PMS-R",
    title: "Post-Market Surveillance Report",
    group: "Post-market",
    regulation: "EU MDR Art. 85 (Class I devices)",
    purpose: "Summary of PMS results for Class I devices.",
    sections: [
      { heading: "Device identification", block: "identification" },
      {
        heading: "Reporting period and scope",
        ai: "Reporting period as a placeholder.",
      },
      {
        heading: "Post-market data on similar devices",
        block: "post_market_similar",
      },
      {
        heading: "Own complaint and vigilance data",
        ai: "Placeholders — manufacturer complaint data is not in the facts.",
      },
      {
        heading: "Changes and preventive/corrective actions",
        block: "change_description",
      },
      { heading: "Conclusions", ai: "Conditional conclusion." },
    ],
    notApplicable: (p) =>
      EU_ONLY(p) ??
      (isClassI(p)
        ? null
        : "PMS Report is for Class I devices; Class IIa and higher use the PSUR (MDR Art. 85/86)"),
    recommend: (c) =>
      euInScope(c) && classI(c) && notLow(c)
        ? "Class I device in the EU; the change affects its PMS data"
        : null,
  },
  {
    type: "psur",
    code: "PSUR",
    title: "Periodic Safety Update Report",
    group: "Post-market",
    regulation: "EU MDR Art. 86; MDCG 2022-21 (Class IIa and higher)",
    purpose:
      "Periodic benefit-risk conclusion, PMS results, PMCF findings and sales/usage.",
    sections: [
      { heading: "Device identification", block: "identification" },
      { heading: "Intended purpose", block: "intended_use" },
      {
        heading: "Reporting period and data collection",
        ai: "Period and methods, placeholders for dates.",
      },
      {
        heading: "Volume of sales and population using the device",
        ai: "Placeholders only — sales data is not in the facts.",
      },
      {
        heading: "Post-market data on similar devices",
        block: "post_market_similar",
      },
      {
        heading: "Own serious incidents, complaints and trends",
        ai: "Placeholders — manufacturer data is not in the facts.",
      },
      { heading: "Changes during the period", block: "change_description" },
      { heading: "Risk impact of the changes", block: "risk_impact" },
      {
        heading: "Benefit-risk conclusion",
        ai: "Conditional benefit-risk conclusion.",
      },
    ],
    notApplicable: (p) =>
      EU_ONLY(p) ??
      (isClassI(p)
        ? "PSUR is for Class IIa and higher; Class I devices use the PMS Report (MDR Art. 86)"
        : null),
    recommend: (c) =>
      euInScope(c) && !classI(c) && notLow(c)
        ? "EU Class IIa or higher; the change affects the benefit-risk picture"
        : null,
  },
  {
    type: "pmcf-plan",
    code: "PMCF-P",
    title: "Post-Market Clinical Follow-up Plan",
    group: "Post-market",
    regulation: "EU MDR Annex XIV Part B; MDCG 2020-7",
    purpose:
      "Proactive clinical data collection to confirm safety and performance after the change.",
    sections: [
      { heading: "Device identification", block: "identification" },
      { heading: "Intended purpose", block: "intended_use" },
      {
        heading: "Change and residual uncertainties",
        block: "change_description",
      },
      {
        heading: "Objectives",
        ai: "PMCF objectives targeting the uncertainties the change creates.",
      },
      {
        heading: "Methods",
        ai: "General and specific methods (user surveys, registries, studies), with sample sizes as placeholders.",
      },
      { heading: "Hazards to follow up", block: "risk_impact" },
      { heading: "Timeline and responsibilities", ai: "Placeholders." },
    ],
    notApplicable: EU_ONLY,
    recommend: (c) =>
      euInScope(c) && c.report.impactLevel === "High"
        ? "High-impact change in the EU"
        : null,
  },
  {
    type: "pmcf-report",
    code: "PMCF-ER",
    title: "PMCF Evaluation Report",
    group: "Post-market",
    regulation: "EU MDR Annex XIV Part B; MDCG 2020-8",
    purpose:
      "Results of PMCF activities and their impact on the clinical evaluation.",
    sections: [
      { heading: "Device identification", block: "identification" },
      {
        heading: "PMCF activities performed",
        ai: "Placeholders — results are not in the facts.",
      },
      {
        heading: "Post-market data on similar devices",
        block: "post_market_similar",
      },
      {
        heading: "Impact on the clinical evaluation and risk management",
        block: "risk_impact",
      },
      { heading: "Conclusions", ai: "Conditional conclusion." },
    ],
    notApplicable: EU_ONLY,
    recommend: () => null,
  },
];

export function templateFor(type: string): DocTemplate | undefined {
  return TEMPLATES.find((t) => t.type === type);
}
