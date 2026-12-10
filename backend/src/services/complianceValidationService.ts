import { chatComplete, embedText } from "../llm/openaiClient.js";
import { SourceRegistry, type Source } from "../llm/sources.js";
import { retrieveRelevantGuidance } from "../ml/embeddings.js";
import {
  getTitle21Sections,
  sectionsForRiskClass,
  type EcfrSection,
} from "../repository/ecfrRepository.js";
import {
  getMdrAnnexSections,
  getMdrArticles,
  type EurLexArticle,
} from "../repository/eurLexRepository.js";
import {
  parseSubmissionNumbers,
  search510kForProduct,
  searchClassificationForProduct,
  searchPma,
  searchRecalls,
} from "../repository/openFdaRepository.js";
import { getProductById } from "../repository/productRepository.js";
import {
  listCertificates,
  listDocuments,
  type ProductCertificate,
  type ProductDocument,
} from "../repository/productDossierRepository.js";
import {
  insertValidation,
  lastCharacteristics,
  searchChunksIn,
  standardCitingChunks,
  type ComplianceValidation,
  type OverallStatus,
  type ValidationPurpose,
} from "../repository/complianceRepository.js";
import { getSetting } from "../repository/settingsRepository.js";
import {
  DEFAULT_CHARACTERISTICS,
  STANDARD_REFS,
  STANDARDS_DISCLAIMER,
  labelingSections,
  mdrReferences,
  parseClassFor,
  parseDeviceClass,
  rulesFor,
  type DeviceCharacteristics,
  type Policy,
} from "../compliance/rules.js";
import type { Product } from "../types.js";
import { logger } from "../utils/logger.js";

// ---------- Types ----------

export type FindingStatus =
  | "Met"
  | "Partially met"
  | "Not met"
  | "Not assessable";
const FINDING_STATUSES: FindingStatus[] = [
  "Met",
  "Partially met",
  "Not met",
  "Not assessable",
];

export interface ChecklistItem {
  key: string;
  label: string;
  basis: string;
  required: boolean;
  status: "present" | "missing" | "not-applicable";
  files: string[];
  matchedBy:
    | "document-type"
    | "certificate"
    | "file-name"
    | "product-field"
    | null;
}

export interface Finding {
  id: string;
  area:
    | "Required documents"
    | "FDA records"
    | "Certificates"
    | "Regulation"
    | "Document content";
  requirement: string;
  citation: string;
  status: FindingStatus;
  rationale: string;
  requiredUpdate: string;
  sourceIds: string[];
  verified: boolean;
  origin: "rule" | "live-check" | "ai";
}

export interface StandardCheck {
  standard: string;
  expected: string;
  cited: string[];
  status: "current" | "outdated" | "not-cited";
  files: string[];
}

const POLICY_NAME: Record<Policy, string> = {
  "US-FDA": "US FDA requirements (21 CFR)",
  "EU-MDR": "the EU Medical Device Regulation (EU) 2017/745 (MDR)",
};

// ---------- Characteristics ----------

export function normalizeCharacteristics(raw: unknown): DeviceCharacteristics {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out = { ...DEFAULT_CHARACTERISTICS };
  for (const k of Object.keys(out) as (keyof DeviceCharacteristics)[]) {
    if (typeof r[k] === "boolean") out[k] = r[k] as boolean;
  }
  return out;
}

/** Device profile to pre-fill: the last run's, else one stored for the product (demo seed), else defaults. */
export async function defaultCharacteristicsFor(
  productId: string,
): Promise<DeviceCharacteristics> {
  const last = await lastCharacteristics(productId);
  if (last) return normalizeCharacteristics(last);
  return normalizeCharacteristics(
    await getSetting<Record<string, boolean> | null>(
      profileKey(productId),
      null,
    ),
  );
}

export const profileKey = (productId: string) =>
  `compliance.profile.${productId}`;

// ---------- Checklist (missing-file check) ----------

export function buildChecklist(
  policy: Policy,
  product: Product,
  docs: ProductDocument[],
  certs: ProductCertificate[],
  cls: string,
  c: DeviceCharacteristics,
  ctx: { gmpExempt: boolean; useProductFields?: boolean } = {
    gmpExempt: false,
  },
): ChecklistItem[] {
  return rulesFor(policy).map((rule) => {
    const req = rule.requiredWhen(cls, c, ctx);
    const byType = docs.filter((d) => rule.docTypes.includes(d.docType));
    const byCert = certs.filter((x) => rule.certTypes?.includes(x.certType));
    // File-name fallback only for files left as "Other" / generic types.
    const byName = docs.filter(
      (d) =>
        !byType.includes(d) &&
        (d.docType === "Other" || d.docType === "Technical documentation") &&
        rule.fileKeywords.test(d.fileName),
    );
    const field =
      rule.productField && ctx.useProductFields !== false
        ? String(product[rule.productField] ?? "").trim()
        : "";

    let matchedBy: ChecklistItem["matchedBy"] = null;
    let files: string[] = [];
    if (byType.length) {
      matchedBy = "document-type";
      files = byType.map((d) => d.fileName);
    } else if (byCert.length) {
      matchedBy = "certificate";
      files = byCert.map((x) =>
        [x.certType, x.certNumber].filter(Boolean).join(" "),
      );
    } else if (byName.length) {
      matchedBy = "file-name";
      files = byName.map((d) => d.fileName);
    } else if (field) {
      matchedBy = "product-field";
      files = [
        rule.productField === "currentSpec"
          ? "Product record: Specifications"
          : `Product record: ${field}`,
      ];
    }

    const present = matchedBy !== null;
    return {
      key: rule.key,
      label: rule.label,
      basis: rule.basis,
      required: req === true,
      status:
        req === "na" && !present
          ? "not-applicable"
          : present
            ? "present"
            : "missing",
      files,
      matchedBy,
    };
  });
}

/** Class to use: the explicit choice on the page, else the product record. */
function classFor(
  policy: Policy,
  product: Product,
  override?: string | null,
): string {
  return parseClassFor(policy, override || product.riskClass);
}

export async function getChecklist(
  productId: string,
  raw: unknown,
  policy: Policy,
  classOverride?: string | null,
) {
  const [product, docs, certs] = await Promise.all([
    getProductById(productId),
    listDocuments(productId),
    listCertificates(productId),
  ]);
  const characteristics = raw
    ? normalizeCharacteristics(raw)
    : await defaultCharacteristicsFor(productId);
  const cls = classFor(policy, product, classOverride);
  return {
    policy,
    deviceClass: cls,
    characteristics,
    checklist: buildChecklist(
      policy,
      product,
      docs,
      certs,
      cls,
      characteristics,
    ),
  };
}

// ---------- Standards (edition check only) ----------

async function checkStandards(
  productId: string,
  documentIds: string[] | null,
): Promise<StandardCheck[]> {
  const chunks = await standardCitingChunks(productId, documentIds);
  const out: StandardCheck[] = [];
  for (const ref of STANDARD_REFS) {
    const cited = new Set<string>();
    const files = new Set<string>();
    let outdated = false;
    for (const ch of chunks) {
      for (const m of ch.text.matchAll(new RegExp(ref.pattern.source, "gi"))) {
        const year = Number(m[1]);
        cited.add(`${ref.label}:${year}`);
        files.add(ch.fileName);
        if (year < ref.year) outdated = true;
      }
    }
    if (!cited.size) continue; // only report standards the files actually cite
    out.push({
      standard: ref.label,
      expected: ref.expected,
      cited: [...cited].sort(),
      status: outdated ? "outdated" : "current",
      files: [...files],
    });
  }
  return out;
}

// ---------- Live data ----------

interface LiveData {
  policy: Policy;
  fetchedAt: string;
  openFDA?: {
    classification: any[];
    submissions: any[];
    pma: any[];
    recalls: any[];
    failedLookups: { lookup: string; error: string }[];
  };
  ecfr?: {
    requested: string[];
    sections: EcfrSection[];
    errors: { section: string; error: string }[];
  };
  eurLex?: {
    requested: string[];
    sections: EurLexArticle[];
    missing: string[];
  };
  guidance: { source: "local guidance set"; chunks: number };
  errors: string[];
}

async function fetchLiveUs(
  product: Product,
  c: DeviceCharacteristics,
): Promise<LiveData> {
  const ids = parseSubmissionNumbers(product.fdaSubmissionNumbers);
  const lookups = {
    classification: () =>
      searchClassificationForProduct(product.name, product.fdaProductCode),
    submissions: () => search510kForProduct(product.name, ids.k),
    pma: () =>
      ids.p.length
        ? searchPma(product.name, ids.p)
        : Promise.resolve({ results: [] }),
    recalls: () => searchRecalls(product.name),
  };
  const names = Object.keys(lookups) as (keyof typeof lookups)[];
  const settled = await Promise.allSettled(names.map((n) => lookups[n]()));
  const fda: NonNullable<LiveData["openFDA"]> = {
    classification: [],
    submissions: [],
    pma: [],
    recalls: [],
    failedLookups: [],
  };
  settled.forEach((r, i) => {
    const n = names[i];
    if (r.status === "fulfilled")
      fda[n] = ((r.value as any)?.results ?? []).slice(0, 5);
    else
      fda.failedLookups.push({
        lookup: n,
        error: r.reason instanceof Error ? r.reason.message : String(r.reason),
      });
  });

  const regs = fda.classification
    .map((x) => x.regulation_number)
    .filter(Boolean)
    .slice(0, 2);
  const requested = [
    ...new Set([
      ...sectionsForRiskClass(product.riskClass, regs),
      ...labelingSections(c),
    ]),
  ];
  let ecfr: NonNullable<LiveData["ecfr"]> = {
    requested,
    sections: [],
    errors: [],
  };
  try {
    const got = await getTitle21Sections(requested);
    ecfr = { requested, sections: got.sections, errors: got.errors };
  } catch (err) {
    ecfr.errors.push({
      section: "*",
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const errors = [
    ...fda.failedLookups.map((f) => `openFDA ${f.lookup}: ${f.error}`),
    ...ecfr.errors.map((e) => `eCFR ${e.section}: ${e.error}`),
  ];
  return {
    policy: "US-FDA",
    fetchedAt: new Date().toISOString(),
    openFDA: fda,
    ecfr,
    guidance: { source: "local guidance set", chunks: 0 },
    errors,
  };
}

async function fetchLiveEu(
  cls: string,
  c: DeviceCharacteristics,
): Promise<LiveData> {
  const { articles, annexSections } = mdrReferences(cls, c);
  const requested = [
    ...articles.map((a) => `Article ${a}`),
    ...annexSections.map((s) => `Annex ${s.replace(":", " Section ")}`),
  ];
  const errors: string[] = [];
  let sections: EurLexArticle[] = [];
  try {
    const [arts, annex] = await Promise.all([
      getMdrArticles(articles),
      getMdrAnnexSections(annexSections),
    ]);
    sections = [...arts, ...annex];
  } catch (err) {
    errors.push(`EUR-Lex: ${err instanceof Error ? err.message : String(err)}`);
  }
  const got = new Set(sections.map((s) => s.citation));
  const missing = requested.filter((r) => ![...got].some((g) => g.endsWith(r)));
  if (sections.length && missing.length)
    errors.push(`EUR-Lex: not found — ${missing.join(", ")}`);
  return {
    policy: "EU-MDR",
    fetchedAt: new Date().toISOString(),
    eurLex: { requested, sections, missing },
    guidance: { source: "local guidance set", chunks: 0 },
    errors,
  };
}

// ---------- Helpers ----------

const clip = (s: string | null | undefined, n: number) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

const FDA_CLASS_URL = (code: string) =>
  `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfPCD/classification.cfm?ID=${encodeURIComponent(code)}`;
const FDA_510K_URL = (k: string) =>
  `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID=${encodeURIComponent(k)}`;
const FDA_PMA_URL = (p: string) =>
  `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpma/pma.cfm?id=${encodeURIComponent(p)}`;

/** Regulation source ids referenced by a basis text ("21 CFR 801.5", "MDR Article 61", "Annex II Section 4"). */
function regulationIdsIn(text: string, reg: SourceRegistry): string[] {
  const out: string[] = [];
  const regs = reg.all().filter((s) => s.kind === "regulation");
  const addIf = (pred: (title: string) => boolean) => {
    for (const s of regs)
      if (pred(s.title) && !out.includes(s.id)) out.push(s.id);
  };
  for (const m of text.matchAll(/21 CFR (?:Part )?(\d{3,4}(?:\.\d+)?)/g)) {
    const sec = m[1];
    addIf(
      (t) =>
        t.startsWith(`21 CFR ${sec} `) ||
        (!sec.includes(".") && t.startsWith(`21 CFR ${sec}.`)),
    );
  }
  for (const m of text.matchAll(/Article (\d+)/g))
    addIf((t) => new RegExp(`Article ${m[1]}(\\D|$)`).test(t));
  for (const m of text.matchAll(/Annex ([IVX]+) Section (\d+(?:\.\d+)?)/gi)) {
    const [annex, sec] = [m[1].toUpperCase(), m[2].split(".")[0]];
    addIf((t) => new RegExp(`Annex ${annex} Section ${sec}(\\D|$)`).test(t));
  }
  return out;
}

// ---------- Main run ----------

export async function runValidation(
  productId: string,
  rawCharacteristics: unknown,
  policy: Policy,
  classOverride?: string | null,
  intakeInfo?: Record<string, unknown> | null,
  documentIds?: string[] | null,
  /** Renewal reassessment: link the run to the certificate it was started for. */
  link?: { certificateId: string; purpose: ValidationPurpose } | null,
): Promise<ComplianceValidation> {
  const scope = documentIds?.length ? new Set(documentIds) : null;
  const product = await getProductById(productId);
  const [allDocs, allCerts] = await Promise.all([
    listDocuments(productId),
    listCertificates(productId),
  ]);
  const docs = scope ? allDocs.filter((d) => scope.has(d.id)) : allDocs;
  const certs = scope ? [] : allCerts;
  const c = rawCharacteristics
    ? normalizeCharacteristics(rawCharacteristics)
    : await defaultCharacteristicsFor(productId);
  const recordedClass = classFor(policy, product, classOverride);

  const live =
    policy === "US-FDA"
      ? await fetchLiveUs(product, c)
      : await fetchLiveEu(recordedClass, c);
  const fdaClass = live.openFDA?.classification[0];
  const liveClass =
    policy === "US-FDA" && fdaClass?.device_class
      ? parseDeviceClass(String(fdaClass.device_class))
      : "unknown";
  const cls = liveClass !== "unknown" ? liveClass : recordedClass;
  const gmpExempt =
    String(fdaClass?.gmp_exempt_flag ?? "").toUpperCase() === "Y";

  const checklist = buildChecklist(policy, product, docs, certs, cls, c, {
    gmpExempt,
    useProductFields: !scope,
  });
  const rules = rulesFor(policy);
  const standards = await checkStandards(
    productId,
    scope ? [...scope] : null,
  ).catch((err) => {
    live.errors.push(
      `Standards scan: ${err instanceof Error ? err.message : String(err)}`,
    );
    return [] as StandardCheck[];
  });

  // ----- Citation registry -----
  const reg = new SourceRegistry();
  for (const s of live.ecfr?.sections ?? []) {
    reg.add(`ecfr:${s.citation}`, {
      kind: "regulation",
      market: "US",
      title: `${s.citation} (eCFR, as of ${s.asOf})`,
      url: s.url,
      excerpt: clip(s.text, 400),
    });
  }
  for (const a of live.eurLex?.sections ?? []) {
    reg.add(`mdr:${a.citation}`, {
      kind: "regulation",
      market: "EU",
      title: `${a.citation}${a.title ? ` — ${a.title}` : ""} (${a.sourceLabel ?? `EUR-Lex, fetched ${a.fetchedAt.slice(0, 10)}`})`,
      url: a.url,
      excerpt: clip(a.text, 400),
    });
  }
  for (const x of (live.openFDA?.classification ?? []).slice(0, 2)) {
    reg.add(`fda-class:${x.product_code}`, {
      kind: "fda-record",
      market: "US",
      title: `FDA classification ${x.product_code} — ${x.device_name}, Class ${x.device_class}, 21 CFR ${x.regulation_number}`,
      url: FDA_CLASS_URL(x.product_code),
    });
  }
  for (const k of (live.openFDA?.submissions ?? []).slice(0, 3)) {
    if (!k.k_number) continue;
    reg.add(`510k:${k.k_number}`, {
      kind: "fda-record",
      market: "US",
      title:
        `510(k) ${k.k_number} — ${k.device_name} (${k.decision_description ?? k.decision_code ?? "decision"} ${k.decision_date ?? ""})`.trim(),
      url: FDA_510K_URL(k.k_number),
    });
  }
  for (const p of (live.openFDA?.pma ?? []).slice(0, 3)) {
    if (!p.pma_number) continue;
    const pid = `${p.pma_number}${p.supplement_number ?? ""}`;
    reg.add(`pma:${pid}`, {
      kind: "fda-record",
      market: "US",
      title: `PMA ${p.pma_number} — ${p.trade_name ?? ""} (${p.decision_date ?? ""})`,
      url: FDA_PMA_URL(pid),
    });
  }
  const productSrc = reg.add("product", {
    kind: "product-data",
    title: `${product.name} — product record`,
    excerpt: clip(
      [
        `Class: ${product.riskClass || "—"}`,
        `FDA product code: ${product.fdaProductCode || "—"}`,
        `510(k)/PMA: ${product.fdaSubmissionNumbers || "—"}`,
        `Classification: ${product.currentClassification || "—"}`,
      ].join(" · "),
      400,
    ),
  });
  const certSrc = certs.length
    ? reg.add("certs", {
        kind: "product-data",
        title: `${product.name} — certificates on file`,
        excerpt: clip(
          certs
            .map((x) =>
              [
                x.certType,
                x.certNumber,
                x.expiresOn && `expires ${x.expiresOn}`,
              ]
                .filter(Boolean)
                .join(" "),
            )
            .join("; "),
          400,
        ),
      })
    : null;

  // ----- Findings -----
  const findings: Finding[] = [];
  const push = (f: Omit<Finding, "id">) =>
    findings.push({ id: `F${findings.length + 1}`, ...f });

  // 1) Missing files (rule check, before any AI)
  for (const item of checklist.filter(
    (i) => i.required && i.status === "missing",
  )) {
    push({
      area: "Required documents",
      requirement: item.label,
      citation: item.basis,
      status: "Not met",
      rationale: `No file found for "${item.label}". Upload it with the matching document type${rules.find((r) => r.key === item.key)?.certTypes?.length ? " or add the certificate" : ""}.`,
      requiredUpdate: `Provide: ${item.label}.`,
      sourceIds: regulationIdsIn(item.basis, reg),
      verified: true, // the absence itself is a fact from the upload list
      origin: "rule",
    });
  }

  // 2) Device class
  if (policy === "US-FDA") {
    if (fdaClass) {
      const sid = reg.idFor(`fda-class:${fdaClass.product_code}`)!;
      const mismatch =
        recordedClass !== "unknown" &&
        liveClass !== "unknown" &&
        recordedClass !== liveClass;
      push({
        area: "FDA records",
        requirement: "Device class matches FDA classification",
        citation: `21 CFR ${fdaClass.regulation_number}`,
        status: mismatch
          ? "Not met"
          : recordedClass === "unknown"
            ? "Partially met"
            : "Met",
        rationale: mismatch
          ? `Recorded class is Class ${recordedClass}; FDA classification for product code ${fdaClass.product_code} is Class ${liveClass}.`
          : recordedClass === "unknown"
            ? `FDA lists product code ${fdaClass.product_code} as Class ${fdaClass.device_class}; the product record has no class.`
            : `Class ${recordedClass} matches FDA classification for product code ${fdaClass.product_code}.`,
        requiredUpdate: mismatch
          ? "Correct the device class in the product record and in the technical file."
          : recordedClass === "unknown"
            ? `Record Class ${fdaClass.device_class} in the product record.`
            : "",
        sourceIds: [sid, productSrc],
        verified: true,
        origin: "live-check",
      });
    } else {
      push({
        area: "FDA records",
        requirement: "FDA classification found",
        citation: "21 CFR Parts 862–892 (classification regulations)",
        status: "Not assessable",
        rationale: product.fdaProductCode
          ? `openFDA returned no classification for product code ${product.fdaProductCode}.`
          : "No FDA product code on the product record, and a name search found no classification.",
        requiredUpdate:
          "Add the 3-letter FDA product code to the product record.",
        sourceIds: [productSrc],
        verified: true,
        origin: "live-check",
      });
    }

    const ids = parseSubmissionNumbers(product.fdaSubmissionNumbers);
    for (const k of ids.k) {
      const rec = live.openFDA?.submissions.find((s) => s.k_number === k);
      const sid = reg.idFor(`510k:${k}`);
      push({
        area: "FDA records",
        requirement: `510(k) ${k} on FDA record`,
        citation: "21 CFR 807.81",
        status: rec
          ? /SESE|SE\b|substantially equivalent/i.test(
              `${rec.decision_code} ${rec.decision_description}`,
            )
            ? "Met"
            : "Partially met"
          : "Not met",
        rationale: rec
          ? `FDA record: ${rec.decision_description ?? rec.decision_code} on ${rec.decision_date ?? "—"}.`
          : `510(k) ${k} was not found on openFDA.`,
        requiredUpdate: rec
          ? ""
          : "Check the 510(k) number on the product record.",
        sourceIds: [sid, productSrc].filter(Boolean) as string[],
        verified: true,
        origin: "live-check",
      });
    }

    if (live.openFDA?.recalls.length) {
      push({
        area: "FDA records",
        requirement: "Recall history reviewed in risk management",
        citation: "21 CFR Part 806 (corrections and removals)",
        status: "Not assessable",
        rationale: `openFDA lists ${live.openFDA.recalls.length} recall record(s) matching "${product.name}". Confirm they are reflected in the risk management file.`,
        requiredUpdate:
          "Review recalls and update the risk management file if relevant.",
        sourceIds: [],
        verified: false,
        origin: "live-check",
      });
    }
  } else if (recordedClass === "unknown") {
    push({
      area: "Regulation",
      requirement: "EU MDR risk class set",
      citation: "MDR Article 51; Annex VIII (classification rules)",
      status: "Not assessable",
      rationale: `The product record class "${product.riskClass || "—"}" is not an EU MDR class (I, IIa, IIb, III). Class-dependent requirements were checked as for Class IIa/IIb where applicable.`,
      requiredUpdate:
        "Choose the EU MDR class on the validation page or in the product record.",
      sourceIds: [productSrc],
      verified: true,
      origin: "rule",
    });
  }

  // 3) Certificates
  const today = new Date().toISOString().slice(0, 10);
  // Certificates with a geography (migration 017) only count for their own market;
  // QMS (GLOBAL) and untagged certificates keep the original type-name rule.
  const policyCountry = policy === "US-FDA" ? "US" : "EU";
  const relevantCert = (x: ProductCertificate) =>
    x.countryCode && x.countryCode !== "GLOBAL"
      ? x.countryCode === policyCountry
      : policy === "US-FDA"
        ? !/^EU /.test(x.certType)
        : !/^FDA /.test(x.certType);
  for (const x of certs.filter((x) => relevantCert(x))) {
    if (x.expiresOn && x.expiresOn < today) {
      push({
        area: "Certificates",
        requirement: `${x.certType} valid`,
        citation: x.certType,
        status: "Not met",
        rationale: `${x.certType}${x.certNumber ? ` ${x.certNumber}` : ""} expired on ${x.expiresOn}.`,
        requiredUpdate: "Renew the certificate and upload the new one.",
        sourceIds: certSrc ? [certSrc] : [],
        verified: true,
        origin: "rule",
      });
    } else if (x.status !== "Active") {
      push({
        area: "Certificates",
        requirement: `${x.certType} valid`,
        citation: x.certType,
        status: "Not met",
        rationale: `${x.certType} status is ${x.status}.`,
        requiredUpdate: "Resolve the certificate status.",
        sourceIds: certSrc ? [certSrc] : [],
        verified: true,
        origin: "rule",
      });
    }
  }

  // 4) AI: document content vs requirements
  const regSections: { citation: string; text: string; key: string }[] = [
    ...(live.ecfr?.sections ?? []).map((s) => ({
      citation: s.citation,
      text: s.text,
      key: `ecfr:${s.citation}`,
    })),
    ...(live.eurLex?.sections ?? []).map((a) => ({
      citation: `${a.citation}${a.title ? ` — ${a.title}` : ""}`,
      text: a.text,
      key: `mdr:${a.citation}`,
    })),
  ];
  const requirements: {
    rid: string;
    title: string;
    citation: string;
    regText: string;
    regIds: string[];
    search: string;
    area: Finding["area"];
  }[] = [];
  for (const item of checklist.filter(
    (i) =>
      i.status === "present" &&
      i.matchedBy !== "certificate" &&
      i.matchedBy !== "product-field",
  )) {
    const rule = rules.find((r) => r.key === item.key)!;
    requirements.push({
      rid: `R${requirements.length + 1}`,
      title: item.label,
      citation: item.basis,
      regText: "",
      regIds: regulationIdsIn(item.basis, reg),
      search: `${item.label}: ${rule.searchText}`,
      area: "Document content",
    });
  }
  for (const s of regSections) {
    requirements.push({
      rid: `R${requirements.length + 1}`,
      title: s.citation,
      citation: s.citation,
      regText: clip(s.text, 1800),
      regIds: [reg.idFor(s.key)!],
      search: clip(s.text, 600),
      area: "Regulation",
    });
  }

  let aiError: string | null = null;
  if (requirements.length) {
    try {
      const hasChunks = docs.some((d) => d.chunkCount > 0);
      const evidence = new Map<string, string[]>();
      if (hasChunks) {
        await Promise.all(
          requirements.map(async (r) => {
            const emb = await embedText(r.search);
            const chunks = await searchChunksIn(
              productId,
              scope ? [...scope] : null,
              emb,
              3,
            );
            evidence.set(
              r.rid,
              chunks.map((ch, i) =>
                reg.add(
                  `pdoc:${ch.documentId}:${ch.chunkText.slice(0, 40)}:${i}`,
                  {
                    kind: "product-document",
                    title: `${ch.fileName} (${ch.docType})`,
                    excerpt: clip(ch.chunkText, 400),
                  },
                ),
              ),
            );
          }),
        );
      }
      const guidance = await retrieveRelevantGuidance(
        `${product.name} ${product.currentClassification ?? ""} ${checklist
          .filter((i) => i.required)
          .map((i) => i.label)
          .join(", ")}`,
        6,
        [policy === "US-FDA" ? "FDA" : "EU MDR"],
      ).catch((err) => {
        live.errors.push(
          `Guidance search: ${err instanceof Error ? err.message : String(err)}`,
        );
        return [];
      });
      live.guidance.chunks = guidance.length;
      const guidanceIds = guidance.map((g) =>
        reg.add(`guid:${g.id}`, {
          kind: "guidance",
          market: policy === "US-FDA" ? "US" : "EU",
          title: `Guidance — ${g.sourceDoc.replace(/-/g, " ")}`,
          excerpt: clip(g.chunkText, 400),
        }),
      );

      const byId = new Map(reg.all().map((s) => [s.id, s]));
      const fullExcerpt = (id: string, n: number) => {
        const s = byId.get(id);
        return s ? `[${id}] ${s.title}: ${clip(s.excerpt, n)}` : "";
      };
      const classText =
        policy === "US-FDA"
          ? `FDA Class ${cls}${fdaClass ? ` (product code ${fdaClass.product_code}, 21 CFR ${fdaClass.regulation_number})` : ""}`
          : `EU MDR Class ${cls}`;

      const userPrompt = [
        `POLICY: ${POLICY_NAME[policy]}`,
        `PRODUCT: ${product.name} ${product.model ?? ""} — ${classText}.`,
        `Device profile: ${
          Object.entries(c)
            .filter(([, v]) => v)
            .map(([k]) => k)
            .join(", ") || "none ticked"
        }.`,
        `Specification on record: ${clip(product.currentSpec, 600) || "—"}`,
        "",
        "REQUIREMENTS:",
        ...requirements.map((r) =>
          [
            `--- ${r.rid}: ${r.title} (${r.citation})`,
            r.regText
              ? `Regulation text [${r.regIds.join(", ")}]: ${r.regText}`
              : r.regIds.length
                ? `Regulation sources: ${r.regIds.join(", ")}`
                : "",
            "Evidence from the product's files:",
            ...(evidence.get(r.rid) ?? []).map((id) => fullExcerpt(id, 700)),
            (evidence.get(r.rid) ?? []).length
              ? ""
              : "(no matching passage found in the uploaded files)",
          ]
            .filter(Boolean)
            .join("\n"),
        ),
        "",
        `GUIDANCE EXCERPTS (local ${policy === "US-FDA" ? "FDA" : "EU / MDCG"} set):`,
        ...guidanceIds.map((id) => fullExcerpt(id, 600)),
        guidanceIds.length ? "" : "(none)",
        "",
        `OTHER SOURCES: ${fullExcerpt(productSrc, 300)}${certSrc ? `\n${fullExcerpt(certSrc, 300)}` : ""}`,
      ].join("\n");

      const system = [
        `You are a regulatory affairs assistant. You check an EXISTING medical device's documentation against ${POLICY_NAME[policy]}.`,
        "Use ONLY the sources given. Never assume evidence that is not in the excerpts.",
        'For each requirement return a status: "Met", "Partially met", "Not met" or "Not assessable".',
        "- Met: the product's files clearly show the requirement is addressed. Cite the product-document source AND the regulation/guidance source.",
        "- Partially met: some evidence, but something specific is missing or out of date — say what.",
        "- Not met: the excerpts show the requirement is not addressed, or contradict it.",
        "- Not assessable: the excerpts are not enough to decide (say what file/section would be needed).",
        "Some regulation sections set obligations that apply only when a change is made or to the regulator/notified body; for those, judge only what the manufacturer's files should show, or mark Not assessable.",
        "Cite sources inline with their ids in square brackets, e.g. [S3]. Also list them in sourceIds.",
        "requiredUpdate: the concrete document and section to add or change. Empty string when Met.",
        'Return JSON only: {"findings":[{"requirementId":"R1","status":"Met","rationale":"… [S2][S5]","requiredUpdate":"","sourceIds":["S2","S5"]}]}',
        "Return exactly one finding per requirement id.",
      ].join("\n");

      const raw = await chatComplete(system, userPrompt, {
        jsonMode: true,
        temperature: 0.1,
      });
      const parsed = JSON.parse(raw) as { findings?: any[] };
      const known = new Set(reg.all().map((s) => s.id));
      for (const r of requirements) {
        const f = (parsed.findings ?? []).find(
          (x) => x?.requirementId === r.rid,
        );
        const status: FindingStatus = FINDING_STATUSES.includes(f?.status)
          ? f.status
          : "Not assessable";
        const cited = [
          ...new Set<string>([
            ...((Array.isArray(f?.sourceIds) ? f.sourceIds : []) as string[]),
            ...[...String(f?.rationale ?? "").matchAll(/\[(S\d+)\]/g)].map(
              (m) => m[1],
            ),
          ]),
        ].filter((id) => known.has(id));
        const citesProductFile = cited.some(
          (id) => byId.get(id)?.kind === "product-document",
        );
        push({
          area: r.area,
          requirement: r.title,
          citation: r.citation,
          status,
          rationale: String(
            f?.rationale ?? "The AI returned no result for this requirement.",
          ),
          requiredUpdate: String(f?.requiredUpdate ?? ""),
          sourceIds: cited,
          verified: cited.length > 0 && (status !== "Met" || citesProductFile), // a "Met" without a product-file citation is not proven
          origin: "ai",
        });
      }
    } catch (err) {
      aiError = err instanceof Error ? err.message : String(err);
      logger.error("Compliance validation: AI check failed", {
        productId,
        policy,
        error: aiError,
      });
      live.errors.push(`AI check: ${aiError}`);
      for (const r of requirements) {
        push({
          area: r.area,
          requirement: r.title,
          citation: r.citation,
          status: "Not assessable",
          rationale: `The AI content check could not run (${aiError}).`,
          requiredUpdate: "Re-run the validation.",
          sourceIds: r.regIds,
          verified: false,
          origin: "ai",
        });
      }
    }
  }

  // 5) Standards findings
  for (const s of standards.filter((x) => x.status === "outdated")) {
    push({
      area: "Document content",
      requirement: `${s.standard} edition`,
      citation: s.expected,
      status: "Partially met",
      rationale: `Files cite ${s.cited.join(", ")}; reference edition is ${s.expected}. ${STANDARDS_DISCLAIMER}`,
      requiredUpdate: `Update references in ${s.files.join(", ")} to ${s.expected} (or record the gap assessment).`,
      sourceIds: [],
      verified: false,
      origin: "rule",
    });
  }

  // ----- Summary + overall status -----
  const count = (st: FindingStatus) =>
    findings.filter((f) => f.status === st).length;
  const summary = {
    policy,
    deviceClass: cls,
    classSource:
      liveClass !== "unknown"
        ? "openFDA"
        : classOverride
          ? "selected on the page"
          : "product record",
    met: count("Met"),
    partial: count("Partially met"),
    notMet: count("Not met"),
    notAssessable: count("Not assessable"),
    unverified: findings.filter((f) => !f.verified).length,
    missingFiles: checklist.filter((i) => i.required && i.status === "missing")
      .length,
    requiredFiles: checklist.filter((i) => i.required).length,
    outdatedStandards: standards.filter((s) => s.status === "outdated").length,
    liveErrors: live.errors.length,
    aiError,
    disclaimer:
      "AI-assisted first check. Findings must be reviewed by Regulatory Affairs before any decision. " +
      STANDARDS_DISCLAIMER,
  };
  const overallStatus: OverallStatus =
    summary.notMet > 0 || summary.missingFiles > 0
      ? "Gaps found"
      : summary.partial > 0 ||
          summary.notAssessable > 0 ||
          summary.unverified > 0 ||
          aiError
        ? "Needs review"
        : "Compliant";

  // Keep sources that something cites, plus the regulation/FDA records used.
  const used = new Set(findings.flatMap((f) => f.sourceIds));
  const sources: Source[] = reg
    .all()
    .filter(
      (s) =>
        used.has(s.id) || s.kind === "regulation" || s.kind === "fda-record",
    );

  return insertValidation({
    productId,
    policy,
    deviceClass: cls,
    overallStatus,
    characteristics: c as unknown as Record<string, boolean>,
    checklist,
    findings,
    standards,
    sources,
    liveData: {
      ...(live as unknown as Record<string, unknown>),
      ...(intakeInfo ? { intake: intakeInfo } : {}),
    },
    summary,
    certificateId: link?.certificateId ?? null,
    purpose: link?.purpose ?? "validation",
  });
}
