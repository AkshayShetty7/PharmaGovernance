export interface DeviceCharacteristics {
  hasSoftware: boolean;
  connected: boolean; // network / wireless / USB data connection → cybersecurity
  electrical: boolean; // mains or battery powered
  patientContact: boolean; // direct or indirect body contact
  isSterile: boolean; // supplied sterile
  isImplant: boolean;
  isPrescription: boolean; // Rx-only
}

export const DEFAULT_CHARACTERISTICS: DeviceCharacteristics = {
  hasSoftware: false,
  connected: false,
  electrical: false,
  patientContact: true,
  isSterile: false,
  isImplant: false,
  isPrescription: true,
};

export const CHARACTERISTIC_LABELS: Record<
  keyof DeviceCharacteristics,
  string
> = {
  hasSoftware: "Contains software / firmware",
  connected: "Connects to a network, wireless or USB (cybersecurity)",
  electrical: "Electrically powered (mains or battery)",
  patientContact: "Contacts the patient's body",
  isSterile: "Supplied sterile",
  isImplant: "Implantable",
  isPrescription: "Prescription use (Rx only)",
};

export const COMPLIANCE_DOC_TYPES = [
  "Technical file",
  "Design specification",
  "Risk management file",
  "Verification & validation report",
  "Clinical evaluation",
  "Instructions for use (IFU)",
  "Labeling",
  "Device description",
  "Indications for use",
  "Biocompatibility report",
  "Electrical safety & EMC report",
  "Software documentation",
  "Cybersecurity documentation",
  "Sterilization validation",
  "Shelf life / packaging validation",
  "Usability engineering file",
  "Quality management system (QMS) procedures",
  "GSPR checklist (MDR Annex I)",
  "Post-market surveillance plan",
  "PSUR / PMS report",
  "PMCF plan / report",
  "Summary of safety and clinical performance (SSCP)",
  "Other",
] as const;

export const COMPLIANCE_CERT_TYPES = [
  "FDA 510(k) clearance",
  "FDA PMA approval",
  "ISO 13485 certificate",
  "EU MDR CE certificate",
  "EU Declaration of Conformity",
  "Test / certification report",
  "Other",
] as const;

export type DeviceClass = "I" | "II" | "III" | "unknown";

export function parseDeviceClass(raw: string | null | undefined): DeviceClass {
  const s = (raw ?? "").toUpperCase();
  if (/\b(III|3)\b/.test(s)) return "III";
  if (/\b(II|2)\b/.test(s)) return "II";
  if (/\b(I|1)\b/.test(s)) return "I";
  return "unknown";
}

export interface ChecklistRule {
  key: string;
  label: string;
  /** Requirement the document answers (shown as the basis + used to search the files). */
  basis: string;
  /** Plain-language search text used to find evidence inside the uploaded files. */
  searchText: string;
  docTypes: string[];
  certTypes?: string[];
  /** File-name keywords used as a fallback when the document type wasn't set. */
  fileKeywords: RegExp;
  /** Also satisfied by a filled-in product field. */
  productField?: "currentSpec" | "fdaSubmissionNumbers";
  requiredWhen: (
    cls: string,
    c: DeviceCharacteristics,
    ctx: { gmpExempt: boolean },
  ) => boolean | "na";
}

export const CHECKLIST_RULES: ChecklistRule[] = [
  {
    key: "device-description",
    label: "Device description / specification",
    basis: "21 CFR 807.87 (510(k) content: device description)",
    searchText:
      "device description, principle of operation, components, materials, specifications",
    docTypes: ["Device description", "Design specification", "Technical file"],
    fileKeywords: /descri|spec|technical/i,
    productField: "currentSpec",
    requiredWhen: () => true,
  },
  {
    key: "indications",
    label: "Intended use / indications for use",
    basis: "21 CFR 807.87(e); 21 CFR 801.4 (meaning of intended uses)",
    searchText:
      "intended use, indications for use, patient population, contraindications",
    docTypes: [
      "Indications for use",
      "Instructions for use (IFU)",
      "Labeling",
      "Technical file",
    ],
    fileKeywords: /indicat|intended/i,
    requiredWhen: () => true,
  },
  {
    key: "labeling",
    label: "Device labeling",
    basis: "21 CFR Part 801 (labeling); 21 CFR 801.20 (UDI on label)",
    searchText:
      "label, manufacturer name and address, UDI, symbols, warnings, Rx only",
    docTypes: ["Labeling"],
    fileKeywords: /label/i,
    requiredWhen: () => true,
  },
  {
    key: "ifu",
    label: "Instructions for use (IFU)",
    basis:
      "21 CFR 801.5 (adequate directions for use); 21 CFR 801.109 (prescription devices)",
    searchText:
      "instructions for use, directions, warnings, precautions, cleaning, maintenance",
    docTypes: ["Instructions for use (IFU)"],
    fileKeywords: /ifu|instruction/i,
    requiredWhen: () => true,
  },
  {
    key: "fda-authorization",
    label: "FDA marketing authorization (510(k) clearance / PMA approval)",
    basis: "21 CFR 807.81 (510(k) required); 21 CFR Part 814 (PMA)",
    searchText:
      "510(k) clearance letter, substantial equivalence, PMA approval order",
    docTypes: [],
    certTypes: ["FDA 510(k) clearance", "FDA PMA approval"],
    fileKeywords: /510|clearance|pma/i,
    productField: "fdaSubmissionNumbers",
    requiredWhen: (cls) => (cls === "I" ? "na" : true),
  },
  {
    key: "qms",
    label: "Quality management system (ISO 13485 / QMSR)",
    basis: "21 CFR Part 820 (QMSR, incorporates ISO 13485:2016)",
    searchText:
      "quality management system, ISO 13485, quality manual, procedures, management review",
    docTypes: ["Quality management system (QMS) procedures"],
    certTypes: ["ISO 13485 certificate"],
    fileKeywords: /qms|quality|13485/i,
    requiredWhen: (_cls, _c, ctx) => (ctx.gmpExempt ? "na" : true),
  },
  {
    key: "risk",
    label: "Risk management file (ISO 14971)",
    basis:
      "21 CFR 820.10 (ISO 13485 clause 7.1); ISO 14971 (FDA-recognized standard)",
    searchText:
      "risk management plan, hazard analysis, risk control, residual risk, benefit-risk",
    docTypes: ["Risk management file"],
    fileKeywords: /risk|fmea|hazard/i,
    requiredWhen: () => true,
  },
  {
    key: "vv",
    label: "Design verification & validation reports",
    basis: "21 CFR 820.10 (ISO 13485 clause 7.3 design and development)",
    searchText:
      "design verification, design validation, test protocol, test report, acceptance criteria",
    docTypes: ["Verification & validation report"],
    fileKeywords: /verif|valid|test.?report|v&v|(^|[^a-z])vv([^a-z]|$)/i,
    requiredWhen: (cls) => (cls === "I" ? "na" : true),
  },
  {
    key: "usability",
    label: "Usability / human factors engineering file",
    basis:
      "IEC 62366-1; FDA guidance 'Applying Human Factors and Usability Engineering to Medical Devices'",
    searchText:
      "usability engineering, human factors, use-related risk, summative evaluation",
    docTypes: ["Usability engineering file"],
    fileKeywords: /usab|human factor/i,
    requiredWhen: (cls) => (cls === "I" ? "na" : true),
  },
  {
    key: "biocompatibility",
    label: "Biocompatibility evaluation (ISO 10993-1)",
    basis: "FDA guidance 'Use of International Standard ISO 10993-1'",
    searchText:
      "biocompatibility, ISO 10993, cytotoxicity, sensitization, irritation, patient-contacting materials",
    docTypes: ["Biocompatibility report"],
    fileKeywords: /biocomp|10993/i,
    requiredWhen: (_cls, c) => (c.patientContact ? true : "na"),
  },
  {
    key: "electrical",
    label: "Electrical safety & EMC (IEC 60601-1 / 60601-1-2)",
    basis: "IEC 60601-1 and IEC 60601-1-2 (FDA-recognized standards)",
    searchText:
      "electrical safety, IEC 60601-1, electromagnetic compatibility, EMC test report",
    docTypes: ["Electrical safety & EMC report"],
    fileKeywords: /60601|electrical|emc/i,
    requiredWhen: (_cls, c) => (c.electrical ? true : "na"),
  },
  {
    key: "software",
    label: "Software documentation (IEC 62304)",
    basis:
      "FDA guidance 'Content of Premarket Submissions for Device Software Functions'; IEC 62304",
    searchText:
      "software requirements, software architecture, software verification, anomalies, IEC 62304",
    docTypes: ["Software documentation"],
    fileKeywords: /software|firmware|62304/i,
    requiredWhen: (_cls, c) => (c.hasSoftware ? true : "na"),
  },
  {
    key: "cybersecurity",
    label: "Cybersecurity documentation (SBOM, threat model)",
    basis:
      "FD&C Act section 524B (cyber devices); FDA premarket cybersecurity guidance",
    searchText:
      "cybersecurity, threat model, SBOM, software bill of materials, vulnerability management",
    docTypes: ["Cybersecurity documentation"],
    fileKeywords: /cyber|sbom|threat/i,
    requiredWhen: (_cls, c) => (c.connected ? true : "na"),
  },
  {
    key: "sterilization",
    label: "Sterilization validation",
    basis:
      "FDA guidance on sterility information in 510(k)s; ISO 11135 / ISO 11137",
    searchText:
      "sterilization validation, sterility assurance level, ethylene oxide, radiation, ISO 11135",
    docTypes: ["Sterilization validation"],
    fileKeywords: /steril/i,
    requiredWhen: (_cls, c) => (c.isSterile ? true : "na"),
  },
  {
    key: "shelf-life",
    label: "Shelf life / packaging validation",
    basis: "ISO 11607-1 (packaging for terminally sterilized devices)",
    searchText:
      "shelf life, packaging validation, accelerated aging, seal integrity, ISO 11607",
    docTypes: ["Shelf life / packaging validation"],
    fileKeywords: /shelf|packag|aging/i,
    requiredWhen: (_cls, c) => (c.isSterile ? true : "na"),
  },
  {
    key: "clinical",
    label: "Clinical evidence",
    basis: "21 CFR 814.20 (PMA application content)",
    searchText:
      "clinical investigation, clinical data, clinical study results, clinical evaluation",
    docTypes: ["Clinical evaluation"],
    fileKeywords: /clinic/i,
    requiredWhen: (cls, c) => (cls === "III" || c.isImplant ? true : "na"),
  },
];

export interface StandardRef {
  key: string;
  label: string;
  pattern: RegExp; // must capture the edition year in group 1
  year: number;
  expected: string;
}

export const STANDARD_REFS: StandardRef[] = [
  {
    key: "iso14971",
    label: "ISO 14971",
    pattern: /ISO\s*14971\s*[:\-–]\s*(\d{4})/gi,
    year: 2019,
    expected: "ISO 14971:2019",
  },
  {
    key: "iso13485",
    label: "ISO 13485",
    pattern: /ISO\s*13485\s*[:\-–]\s*(\d{4})/gi,
    year: 2016,
    expected: "ISO 13485:2016",
  },
  {
    key: "iec62304",
    label: "IEC 62304",
    pattern: /IEC\s*62304\s*[:\-–]\s*(\d{4})/gi,
    year: 2006,
    expected: "IEC 62304:2006 + A1:2015",
  },
  {
    key: "iec60601-1",
    label: "IEC 60601-1",
    pattern: /IEC\s*60601-1\s*[:\-–]\s*(\d{4})/gi,
    year: 2005,
    expected: "IEC 60601-1:2005 + A1:2012 + A2:2020",
  },
  {
    key: "iec60601-1-2",
    label: "IEC 60601-1-2",
    pattern: /IEC\s*60601-1-2\s*[:\-–]\s*(\d{4})/gi,
    year: 2014,
    expected: "IEC 60601-1-2:2014 + A1:2020",
  },
  {
    key: "iec62366-1",
    label: "IEC 62366-1",
    pattern: /IEC\s*62366-1\s*[:\-–]\s*(\d{4})/gi,
    year: 2015,
    expected: "IEC 62366-1:2015 + A1:2020",
  },
  {
    key: "iso10993-1",
    label: "ISO 10993-1",
    pattern: /ISO\s*10993-1\s*[:\-–]\s*(\d{4})/gi,
    year: 2018,
    expected: "ISO 10993-1:2018",
  },
  {
    key: "iso15223-1",
    label: "ISO 15223-1",
    pattern: /ISO\s*15223-1\s*[:\-–]\s*(\d{4})/gi,
    year: 2021,
    expected: "ISO 15223-1:2021",
  },
  {
    key: "iso20417",
    label: "ISO 20417",
    pattern: /ISO\s*20417\s*[:\-–]\s*(\d{4})/gi,
    year: 2021,
    expected: "ISO 20417:2021",
  },
  {
    key: "iso11135",
    label: "ISO 11135",
    pattern: /ISO\s*11135\s*[:\-–]\s*(\d{4})/gi,
    year: 2014,
    expected: "ISO 11135:2014",
  },
  {
    key: "iso11137-1",
    label: "ISO 11137-1",
    pattern: /ISO\s*11137-1\s*[:\-–]\s*(\d{4})/gi,
    year: 2006,
    expected: "ISO 11137-1:2006",
  },
  {
    key: "iso11607-1",
    label: "ISO 11607-1",
    pattern: /ISO\s*11607-1\s*[:\-–]\s*(\d{4})/gi,
    year: 2019,
    expected: "ISO 11607-1:2019",
  },
];

export const STANDARDS_DISCLAIMER =
  "Reference versions are a demo list. Verify against the FDA Recognized Consensus Standards database " +
  "before relying on them. Only the cited edition is checked — standard text is not checked clause by clause.";

/** Extra eCFR sections pulled for compliance (labeling) on top of sectionsForRiskClass(). */
export function labelingSections(c: DeviceCharacteristics): string[] {
  return ["801.1", "801.5", "801.20", ...(c.isPrescription ? ["801.109"] : [])];
}

export type Policy = "US-FDA" | "EU-MDR";
export const POLICIES: { value: Policy; label: string; classes: string[] }[] = [
  {
    value: "US-FDA",
    label: "US — FDA (21 CFR)",
    classes: ["Class I", "Class II", "Class III"],
  },
  {
    value: "EU-MDR",
    label: "EU — MDR (Regulation (EU) 2017/745)",
    classes: ["Class I", "Class IIa", "Class IIb", "Class III"],
  },
];

export function parsePolicy(raw: unknown): Policy {
  return raw === "EU-MDR" ? "EU-MDR" : "US-FDA";
}

export type EuClass = "I" | "IIa" | "IIb" | "III" | "unknown";

/** EU MDR classes (Annex VIII). A plain "Class II" is ambiguous in the EU, so it is unknown. */
export function parseEuClass(raw: string | null | undefined): EuClass {
  const s = (raw ?? "").trim();
  if (/\bIII\b|\b3\b/i.test(s)) return "III";
  if (/\bIIb\b|\b2b\b/i.test(s)) return "IIb";
  if (/\bIIa\b|\b2a\b/i.test(s)) return "IIa";
  if (/\bI\b|\b1\b|\bI[smr]{1,3}\b/i.test(s)) return "I";
  return "unknown";
}

export function parseClassFor(
  policy: Policy,
  raw: string | null | undefined,
): string {
  return policy === "EU-MDR" ? parseEuClass(raw) : parseDeviceClass(raw);
}

const isHighEu = (cls: string) => cls === "IIb" || cls === "III";

export const EU_CHECKLIST_RULES: ChecklistRule[] = [
  {
    key: "device-description",
    label: "Device description and specification",
    basis:
      "MDR Annex II Section 1 (device description and specification, incl. variants and accessories)",
    searchText:
      "device description, intended purpose, principle of operation, variants, accessories, materials, specifications, Basic UDI-DI",
    docTypes: ["Device description", "Design specification", "Technical file"],
    fileKeywords: /descri|spec|technical/i,
    productField: "currentSpec",
    requiredWhen: () => true,
  },
  {
    key: "labeling",
    label: "Label",
    basis:
      "MDR Annex I Section 23 (label and instructions for use); Annex II Section 2",
    searchText:
      "label, manufacturer, authorised representative, CE marking, UDI, symbols, lot, expiry",
    docTypes: ["Labeling"],
    fileKeywords: /label/i,
    requiredWhen: () => true,
  },
  {
    key: "ifu",
    label: "Instructions for use (IFU)",
    basis:
      "MDR Annex I Section 23 (23.4 information in the instructions for use)",
    searchText:
      "instructions for use, intended purpose, indications, contraindications, warnings, residual risks, cleaning",
    docTypes: ["Instructions for use (IFU)"],
    fileKeywords: /ifu|instruction/i,
    requiredWhen: () => true,
  },
  {
    key: "gspr",
    label: "General safety and performance requirements (GSPR) checklist",
    basis: "MDR Annex II Section 4; Annex I",
    searchText:
      "general safety and performance requirements checklist, applicable GSPR, harmonised standards, evidence of conformity",
    docTypes: ["GSPR checklist (MDR Annex I)"],
    fileKeywords: /gspr|annex i\b|essential req/i,
    requiredWhen: () => true,
  },
  {
    key: "risk",
    label: "Benefit-risk analysis and risk management (EN ISO 14971)",
    basis: "MDR Annex I Section 3; Annex II Section 5",
    searchText:
      "risk management plan, hazard analysis, risk control, residual risk, benefit-risk determination",
    docTypes: ["Risk management file"],
    fileKeywords: /risk|fmea|hazard/i,
    requiredWhen: () => true,
  },
  {
    key: "vv",
    label: "Product verification and validation",
    basis: "MDR Annex II Section 6 (pre-clinical and clinical data)",
    searchText:
      "design verification, validation, bench testing, test reports, pre-clinical data",
    docTypes: ["Verification & validation report"],
    fileKeywords: /verif|valid|test.?report|v&v|(^|[^a-z])vv([^a-z]|$)/i,
    requiredWhen: () => true,
  },
  {
    key: "clinical",
    label: "Clinical evaluation report (CER)",
    basis: "MDR Article 61; Annex XIV Part A",
    searchText:
      "clinical evaluation report, clinical data, equivalence, literature review, benefit-risk, clinical performance",
    docTypes: ["Clinical evaluation"],
    fileKeywords: /clinic|cer\b/i,
    requiredWhen: () => true,
  },
  {
    key: "pms-plan",
    label: "Post-market surveillance (PMS) plan",
    basis: "MDR Article 84; Annex III Section 1.1",
    searchText:
      "post-market surveillance plan, data collection, trend reporting, indicators, complaints",
    docTypes: ["Post-market surveillance plan"],
    fileKeywords: /pms|post-market|postmarket/i,
    requiredWhen: () => true,
  },
  {
    key: "psur",
    label: "PSUR (Class IIa/IIb/III) or PMS report (Class I)",
    basis: "MDR Article 86 (PSUR); Article 85 (PMS report, Class I)",
    searchText:
      "periodic safety update report, PMS report, conclusions of benefit-risk, sales volume, PMCF findings",
    docTypes: ["PSUR / PMS report"],
    fileKeywords: /psur|pms report/i,
    requiredWhen: () => true,
  },
  {
    key: "pmcf",
    label: "PMCF plan / evaluation report",
    basis: "MDR Annex XIV Part B (post-market clinical follow-up)",
    searchText:
      "post-market clinical follow-up plan, PMCF evaluation report, clinical follow-up activities",
    docTypes: ["PMCF plan / report"],
    fileKeywords: /pmcf/i,
    requiredWhen: (cls, c) => (isHighEu(cls) || c.isImplant ? true : "na"),
  },
  {
    key: "sscp",
    label: "Summary of safety and clinical performance (SSCP)",
    basis: "MDR Article 32 (implantable and Class III devices)",
    searchText:
      "summary of safety and clinical performance, intended users, residual risks, clinical evidence summary",
    docTypes: ["Summary of safety and clinical performance (SSCP)"],
    fileKeywords: /sscp/i,
    requiredWhen: (cls, c) => (cls === "III" || c.isImplant ? true : "na"),
  },
  {
    key: "doc",
    label: "EU Declaration of Conformity",
    basis: "MDR Article 19; Annex IV",
    searchText:
      "EU declaration of conformity, Basic UDI-DI, risk class, notified body, applicable regulation",
    docTypes: [],
    certTypes: ["EU Declaration of Conformity"],
    fileKeywords: /declaration|doc\b/i,
    requiredWhen: () => true,
  },
  {
    key: "ce-certificate",
    label: "Notified body certificate (CE)",
    basis:
      "MDR Article 52 (conformity assessment); Article 56 (certificates of conformity)",
    searchText:
      "notified body certificate, EU technical documentation certificate, QMS certificate, Annex IX",
    docTypes: [],
    certTypes: ["EU MDR CE certificate"],
    fileKeywords: /ce cert|notified/i,
    // Class I needs a notified body only when sterile / measuring / reusable surgical (only "sterile" is modelled here).
    requiredWhen: (cls, c) => (cls === "I" && !c.isSterile ? "na" : true),
  },
  {
    key: "qms",
    label: "Quality management system (EN ISO 13485)",
    basis: "MDR Article 10(9) (quality management system)",
    searchText:
      "quality management system, ISO 13485, quality manual, procedures, management review",
    docTypes: ["Quality management system (QMS) procedures"],
    certTypes: ["ISO 13485 certificate"],
    fileKeywords: /qms|quality|13485/i,
    requiredWhen: () => true,
  },
  {
    key: "usability",
    label: "Usability engineering file (EN 62366-1)",
    basis: "MDR Annex I Section 5 (use error) and Section 22 (lay persons)",
    searchText:
      "usability engineering, use error, user interface, summative evaluation, lay users",
    docTypes: ["Usability engineering file"],
    fileKeywords: /usab|human factor/i,
    requiredWhen: (cls) => (cls === "I" ? "na" : true),
  },
  {
    key: "biocompatibility",
    label: "Biological evaluation (EN ISO 10993-1)",
    basis:
      "MDR Annex I Section 10 (chemical, physical and biological properties)",
    searchText:
      "biocompatibility, biological evaluation, ISO 10993, cytotoxicity, sensitization, CMR substances",
    docTypes: ["Biocompatibility report"],
    fileKeywords: /biocomp|10993/i,
    requiredWhen: (_cls, c) => (c.patientContact ? true : "na"),
  },
  {
    key: "electrical",
    label: "Electrical safety & EMC (EN 60601-1 / 60601-1-2)",
    basis: "MDR Annex I Section 14 and Section 18 (active devices)",
    searchText:
      "electrical safety, EN 60601-1, electromagnetic compatibility, EMC test report",
    docTypes: ["Electrical safety & EMC report"],
    fileKeywords: /60601|electrical|emc/i,
    requiredWhen: (_cls, c) => (c.electrical ? true : "na"),
  },
  {
    key: "software",
    label: "Software life cycle documentation (EN 62304)",
    basis:
      "MDR Annex I Section 17 (electronic programmable systems and software)",
    searchText:
      "software development life cycle, software verification and validation, IEC 62304, software requirements",
    docTypes: ["Software documentation"],
    fileKeywords: /software|firmware|62304/i,
    requiredWhen: (_cls, c) => (c.hasSoftware ? true : "na"),
  },
  {
    key: "cybersecurity",
    label: "Cybersecurity documentation",
    basis: "MDR Annex I Section 17 (17.2 and 17.4, IT security); MDCG 2019-16",
    searchText:
      "cybersecurity, IT security, unauthorised access, threat model, SBOM, security risk management",
    docTypes: ["Cybersecurity documentation"],
    fileKeywords: /cyber|sbom|threat/i,
    requiredWhen: (_cls, c) => (c.connected ? true : "na"),
  },
  {
    key: "sterilization",
    label: "Sterilization validation",
    basis: "MDR Annex I Section 11 (infection and microbial contamination)",
    searchText:
      "sterilization validation, sterility assurance level, EN ISO 11135, EN ISO 11137",
    docTypes: ["Sterilization validation"],
    fileKeywords: /steril/i,
    requiredWhen: (_cls, c) => (c.isSterile ? true : "na"),
  },
  {
    key: "shelf-life",
    label: "Sterile packaging and shelf-life validation",
    basis: "MDR Annex I Section 11; EN ISO 11607-1",
    searchText:
      "shelf life, sterile barrier system, packaging validation, accelerated aging",
    docTypes: ["Shelf life / packaging validation"],
    fileKeywords: /shelf|packag|aging/i,
    requiredWhen: (_cls, c) => (c.isSterile ? true : "na"),
  },
];

export function rulesFor(policy: Policy): ChecklistRule[] {
  return policy === "EU-MDR" ? EU_CHECKLIST_RULES : CHECKLIST_RULES;
}

/** MDR articles and annex sections pulled live from EUR-Lex for a validation. */
export function mdrReferences(
  cls: string,
  c: DeviceCharacteristics,
): { articles: string[]; annexSections: string[] } {
  const articles = [
    "10",
    "19",
    "27",
    "61",
    "83",
    "84",
    cls === "I" ? "85" : "86",
  ];
  if (cls === "III" || c.isImplant) articles.push("32");
  const annexSections = [
    "I:1",
    "I:3",
    "I:23",
    "II:1",
    "II:4",
    "II:5",
    "II:6",
    "III:1",
  ];
  if (c.patientContact) annexSections.push("I:10");
  if (c.isSterile) annexSections.push("I:11");
  if (c.hasSoftware || c.connected) annexSections.push("I:17");
  if (c.electrical) annexSections.push("I:18");
  return { articles, annexSections };
}
