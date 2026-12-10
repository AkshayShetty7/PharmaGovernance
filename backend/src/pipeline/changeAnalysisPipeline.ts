import { withTransaction } from "../db.js";
import { getProductById } from "../repository/productRepository.js";
import {
  createChange,
  getChangeById,
  updateChangeStatusAndRisk,
  updateChangeType,
  type ChangeRow,
} from "../repository/changeRepository.js";
import { saveReport } from "../repository/reportRepository.js";
import { saveRegulatorySnapshot } from "../repository/regulatorySnapshotRepository.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import { afterAnalysisSafely } from "../services/countryAssessmentService.js";
import { retrieveRelevantGuidance } from "../ml/embeddings.js";
import { detectStandardsFlags } from "../services/standardsFlagService.js";
import { chatCompleteStream } from "../llm/openaiClient.js";
import {
  silentProgress,
  type AnalysisProgress,
} from "../services/analysisEvents.js";
import {
  buildImpactAnalysisPrompt,
  IMPACT_ANALYSIS_SYSTEM_PROMPT,
} from "../llm/prompts.js";
import {
  parseImpactPayload,
  type LlmImpactPayload,
} from "../llm/impactSchema.js";
import { buildSources, collectCitedIds } from "../llm/sources.js";
import {
  parseSubmissionNumbers,
  search510kForProduct,
  searchClassificationForProduct,
  searchPma,
  searchRecalls,
  searchRegistrationListing,
  searchUdi,
} from "../repository/openFdaRepository.js";
import {
  getTitle21Sections,
  sectionsForRiskClass,
} from "../repository/ecfrRepository.js";
import {
  annexCitation,
  defaultMdrAnnexSections,
  defaultMdrArticles,
  getMdrAnnexSections,
  getMdrArticles,
} from "../repository/eurLexRepository.js";
import {
  insertChangeAttachment,
  listAttachmentTextsForChange,
} from "../repository/changeAttachmentRepository.js";
import {
  listBom,
  listCertificates,
  type ProductDocumentChunk,
} from "../repository/productDossierRepository.js";
import { retrieveRelevantProductDocs } from "../ml/productDocuments.js";
import { UpstreamServiceError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import {
  ALL_MARKETS,
  MARKETS,
  marketOfAuthority,
  type Market,
} from "../utils/markets.js";
import type {
  ChangeRequestDetail,
  GuidanceChunk,
  ImpactAnalysisResult,
  Product,
  RegulatoryDecision,
  StandardsFlag,
} from "../types.js";

const CHANGE_CATEGORIES = [
  "Design",
  "Material",
  "Software",
  "Supplier",
  "Labeling",
  "Packaging",
  "Manufacturing",
  "Other",
];
const CLASSIFYING = "Classifying…";
/** Status a change moves to once its (first) AI assessment is done. */
export const POST_ANALYSIS_STATUS = "Engineering Review";

/** A change document uploaded with the request, already converted to text. */
export interface ChangeDocument {
  fileName: string;
  kind: string;
  sizeBytes: number;
  fileHash: string;
  text: string;
  truncated: boolean;
}

// Guidance search embeds the query; keep it well under the embedding model's input limit.
const GUIDANCE_QUERY_MAX_CHARS = 6000;
/** Guidance passages retrieved for EACH selected market. */
const GUIDANCE_PER_MARKET = 5;

/** Older rows stored this placeholder instead of an empty description. */
const LEGACY_PLACEHOLDER = /^See attached document\(s\):/;

/**
 * Step 1 (fast, inside the HTTP request): saves the change, its documents and
 * the submission audit events in ONE transaction, with status 'Analysing'.
 * Either everything is saved or nothing is — no half-created changes.
 */
export async function createChangeRecord(params: {
  productId: string;
  /** Omitted = classified by the AI. */
  changeType?: string;
  title?: string;
  changeDescription: string;
  owner?: string;
  documents?: ChangeDocument[];
  targetMarkets?: Market[];
  /** Set when the product was auto-detected from the description (for the audit trail). */
  productDetection?: Record<string, unknown>;
}): Promise<ChangeRow> {
  const product = await getProductById(params.productId); // 404 before anything is written
  const documents = params.documents ?? [];
  const markets = params.targetMarkets?.length
    ? params.targetMarkets
    : [...ALL_MARKETS];

  return withTransaction(async (tx) => {
    const change = await createChange(
      {
        productId: params.productId,
        changeType: params.changeType ?? CLASSIFYING,
        changeTypeAuto: !params.changeType,
        description: params.changeDescription,
        owner: params.owner,
        targetMarkets: markets,
      },
      tx,
    );

    for (const doc of documents) {
      await insertChangeAttachment(
        {
          changeId: change.id,
          fileName: doc.fileName,
          fileKind: doc.kind,
          sizeBytes: doc.sizeBytes,
          fileHash: doc.fileHash,
          extractedText: doc.text,
          textTruncated: doc.truncated,
        },
        tx,
      );
    }
    if (documents.length) {
      await logAuditEvent(
        {
          changeId: change.id,
          source: "change-documents",
          detail: {
            files: documents.map((d) => ({
              fileName: d.fileName,
              sha256: d.fileHash,
              sizeBytes: d.sizeBytes,
              extractedChars: d.text.length,
              truncated: d.truncated,
            })),
          },
        },
        tx,
      );
    }
    await logAuditEvent(
      {
        changeId: change.id,
        source: "scope",
        detail: {
          targetMarkets: markets,
          product: product.name,
          title: params.title ?? null,
          productDetection: params.productDetection ?? "selected by user",
        },
      },
      tx,
    );
    return change;
  });
}

/**
 * Step 2 (slow, runs in the background — see services/analysisQueue.ts):
 * gathers evidence, calls the LLM, validates its answer and stores the report.
 * Reads everything from the database, so it also works for a retry or after a
 * server restart. Throws on failure; the queue records the error.
 */
export async function analyseChange(
  changeId: string,
  opts: {
    title?: string;
    statusAfter?: string;
    progress?: AnalysisProgress;
  } = {},
): Promise<ImpactAnalysisResult> {
  const progress = opts.progress ?? silentProgress;
  const { change, product, documents } = await progress.track(
    "load",
    "Loading the change and its documents",
    async () => {
      const change = await getChangeById(changeId);
      const product = await getProductById(change.product_id);
      const documents = await listAttachmentTextsForChange(change.id);
      return { change, product, documents };
    },
    (r) =>
      `${r.product.name}${r.documents.length ? ` · ${r.documents.length} attached document(s)` : ""}`,
  );
  const markets = toMarkets(change.target_markets);
  const hasUS = markets.includes("US");
  const hasEU = markets.includes("EU");

  const changeDescription = LEGACY_PLACEHOLDER.test(change.description)
    ? ""
    : change.description;
  const displayDescription =
    changeDescription ||
    `See attached document(s): ${documents.map((d) => d.fileName).join(", ")}`;

  // Everything the user told us about the change: title + typed text + document text.
  const fullChangeText = [
    opts.title,
    changeDescription,
    ...documents.map((d) => d.text),
  ]
    .filter(Boolean)
    .join("\n\n");

  const searchQuery = fullChangeText.slice(0, GUIDANCE_QUERY_MAX_CHARS);
  const [guidanceChunks, regulatoryFacts, bom, certificates, productDocChunks] =
    await Promise.all([
      // Only the selected markets' guidance (FDA and/or MDCG) is searched — separately per
      // market, so one market's documents can't crowd out the other's.
      progress
        .track(
          "guidance",
          "Searching regulatory guidance",
          async () =>
            (
              await Promise.all(
                markets.map((m) =>
                  retrieveRelevantGuidance(searchQuery, GUIDANCE_PER_MARKET, [
                    MARKETS[m].guidanceJurisdiction,
                  ]),
                ),
              )
            ).flat(),
          (r) => `${r.length} relevant passage(s)`,
        )
        .catch((err) => {
          logger.warn("Guidance retrieval failed, continuing without it", {
            error: String(err),
          });
          return [] as GuidanceChunk[];
        }),
      gatherRegulatoryFacts(product, markets, progress),
      progress.track(
        "bom",
        "Loading the bill of materials",
        () => listBom(product.id),
        (r) => (r.length ? `${r.length} line(s)` : "none on file"),
      ),
      progress.track(
        "certs",
        "Loading certificates & approvals",
        () => listCertificates(product.id),
        (r) => (r.length ? `${r.length} on file` : "none on file"),
      ),
      progress
        .track(
          "techdocs",
          "Searching the technical documentation",
          () => retrieveRelevantProductDocs(product.id, searchQuery),
          (r) =>
            r.length
              ? `${r.length} relevant passage(s)`
              : "nothing relevant on file",
        )
        .catch((err) => {
          logger.warn(
            "Product document retrieval failed, continuing without it",
            { error: String(err) },
          );
          return [] as ProductDocumentChunk[];
        }),
    ]);

  await logAuditEvent({
    changeId: change.id,
    source: "product-dossier",
    detail: {
      bomLines: bom.length,
      bomSourceFile: bom[0]?.sourceFile ?? null,
      certificates: certificates.map((c) => ({
        id: c.id,
        type: c.certType,
        number: c.certNumber,
        expiresOn: c.expiresOn,
      })),
      documentPassages: productDocChunks.map((c) => ({
        file: c.fileName,
        score: Number(c.score.toFixed(3)),
      })),
    },
  });

  // One snapshot + audit event per source so each is independently traceable.
  const snapshotSources = [
    { key: "openfda", label: "openFDA", payload: regulatoryFacts.openFDA },
    { key: "ecfr", label: "eCFR", payload: regulatoryFacts.ecfr },
    { key: "eurlex", label: "EUR-Lex", payload: regulatoryFacts.eurLex },
  ] as const;
  for (const s of snapshotSources) {
    if (!s.payload) continue; // market not selected — source not queried
    await saveRegulatorySnapshot(product.id, s.key, s.payload);
    await logAuditEvent({
      changeId: change.id,
      source: s.label,
      detail: { productName: product.name, ...s.payload },
    });
  }
  await logAuditEvent({
    changeId: change.id,
    source: "guidance-retrieval",
    detail: {
      chunksReturned: guidanceChunks.length,
      sourceDocs: [...new Set(guidanceChunks.map((c) => c.sourceDoc))],
    },
  });

  const keywordStandardsFlags = detectStandardsFlags(fullChangeText);

  const sources = buildSources({
    regulatoryFacts,
    guidanceChunks,
    productDocChunks,
    bomLines: bom.length,
    certificates,
    changeDocuments: documents,
    productName: product.name,
  });

  const prompt = buildImpactAnalysisPrompt({
    sources,
    product,
    changeTitle: opts.title,
    changeDescription,
    changeDocuments: documents,
    dossier: { bom, certificates, documentPassages: productDocChunks },
    targetMarkets: markets,
    guidanceChunks,
    regulatoryFacts,
  });

  const llmResult = await completeImpactAnalysis(prompt, progress);
  progress.step("save", "Checking and saving the report", "running");

  const standardsFlags = mergeStandardsFlags(
    keywordStandardsFlags,
    llmResult.standardsFlags,
  );

  // Keep only ids that really exist: from the inline [S#] markers first, then the model's own list.
  const known = new Set(sources.all().map((s) => s.id));
  const { citedSources: declared, ...cited } = llmResult;
  const citedSourceIds = [
    ...new Set([
      ...collectCitedIds(cited, known),
      ...declared.filter((id) => known.has(id)),
    ]),
  ];

  const aiCategory = CHANGE_CATEGORIES.find(
    (c) =>
      c.toLowerCase() ===
      String(llmResult.changeCategory ?? "")
        .trim()
        .toLowerCase(),
  );
  const changeType = change.change_type_auto
    ? (aiCategory ?? "Other")
    : change.change_type;
  if (changeType !== change.change_type)
    await updateChangeType(change.id, changeType);

  const submittedAt = new Date(change.created_at).toISOString();
  const analysedAt = new Date().toISOString();

  const detail: ChangeRequestDetail = {
    id: change.display_id ?? change.id,
    // No title field on the form any more: the AI writes a short one from the description.
    title:
      opts.title ||
      llmResult.changeTitle?.trim().slice(0, 120) ||
      `${product.name} ${changeType} change`,
    changeType,
    description: displayDescription,
    targetMarkets: markets,
    sources: sources.all(),
    citedSourceIds,
    product: product.name,
    model: product.model,
    version: product.version,
    productLine: product.productLine,
    riskClass: product.riskClass,
    markets: product.markets,
    dataSources: [
      { name: "PLM System (live)", connected: false },
      {
        name: `Bill of Materials${bom.length ? ` (${bom.length} lines)` : ""}`,
        connected: bom.length > 0,
      },
      {
        name: `Certificates & approvals${certificates.length ? ` (${certificates.length})` : ""}`,
        connected: certificates.length > 0,
      },
      {
        name: "Technical documentation",
        connected: productDocChunks.length > 0,
      },
      ...(hasUS
        ? [
            {
              name: "US FDA device data (openFDA)",
              connected: !!regulatoryFacts.openFDA?.ok,
            },
            {
              name: "US FDA rule text (eCFR)",
              connected: !!regulatoryFacts.ecfr?.ok,
            },
          ]
        : []),
      ...(hasEU
        ? [
            {
              name: "EU MDR rule text (EUR-Lex)",
              connected: !!regulatoryFacts.eurLex?.ok,
            },
          ]
        : []),
      { name: "Guidance Knowledge Base", connected: guidanceChunks.length > 0 },
    ],
    productInfo: [
      {
        key: "specifications",
        title: "Specifications",
        body: product.currentSpec ?? "Not on file yet.",
      },
      {
        key: "classification",
        title: "Current Classification",
        body: product.currentClassification ?? "Not on file yet.",
      },
      {
        key: "fda-ids",
        title: "Regulatory Identifiers",
        body:
          [
            product.fdaProductCode &&
              `FDA product code: ${product.fdaProductCode}`,
            product.fdaSubmissionNumbers &&
              `FDA submissions: ${product.fdaSubmissionNumbers}`,
            product.udiDi && `UDI-DI: ${product.udiDi}`,
          ]
            .filter(Boolean)
            .join(" · ") ||
          "Not on file yet — add them on the product page for exact FDA lookups.",
      },
      {
        key: "bom",
        title: "Bill of Materials (BOM)",
        body: bom.length
          ? `${bom.length} line items from ${bom[0].sourceFile} (imported ${isoDay(bom[0].importedAt)}).`
          : "No BOM on file.",
      },
      {
        key: "approvals",
        title: "Existing Approvals & Certificates",
        body: certificates.length
          ? certificates
              .map((c) =>
                [
                  c.certType,
                  c.certNumber,
                  c.authority,
                  c.expiresOn && `expires ${c.expiresOn}`,
                  c.status !== "Active" && c.status,
                ]
                  .filter(Boolean)
                  .join(" · "),
              )
              .join("\n")
          : "No certificates on file.",
      },
      {
        key: "tech-docs",
        title: "Technical Documentation Consulted",
        body: productDocChunks.length
          ? [
              ...new Set(
                productDocChunks.map((c) => `${c.fileName} (${c.docType})`),
              ),
            ].join("\n")
          : "No technical documentation on file.",
      },
    ],
    impactScore: llmResult.impactScore,
    aiConfidence: llmResult.aiConfidence,
    impactLevel: llmResult.impactLevel,
    analysisSummary: llmResult.analysisSummary,
    categoryImpacts: llmResult.categoryImpacts,
    authorities: scopeAuthorities(llmResult.authorities, markets),
    aiInsight: llmResult.aiInsight,
    affectedDocuments: documents.length
      ? [
          {
            key: "submitted",
            title: "Submitted change documents",
            children: documents.map((d, i) => ({
              key: `doc-${i}`,
              title: d.fileName,
            })),
          },
        ]
      : [],
    requiredActivities: llmResult.requiredActivities,
    missingDocuments: llmResult.missingDocuments,
    complianceRisks: llmResult.complianceRisks,
    topRisks: llmResult.topRisks,
    immediateActions: llmResult.immediateActions,
    regulatoryActions: llmResult.regulatoryActions,
    effortEstimate: llmResult.effortEstimate,
    regulatoryDecisions: guardDecisions(
      scopeAuthorities(llmResult.regulatoryDecisions, markets),
      markets,
      regulatoryFacts,
    ),
    riskImpact: llmResult.riskImpact,
    affectedItems: verifyAffectedItems(
      llmResult.affectedItems,
      bom,
      certificates,
    ),
    // Dates are ISO strings; the frontend formats them for the viewer.
    workflow: [
      { step: 1, name: "Submitted", status: "done", date: submittedAt },
      { step: 2, name: "AI Assessment", status: "done", date: analysedAt },
      {
        step: 3,
        name: "Engineering Review",
        status: "active",
        meta: "In Progress",
      },
      { step: 4, name: "Quality Review", status: "pending", meta: "Pending" },
      {
        step: 5,
        name: "Regulatory Review",
        status: "pending",
        meta: "Pending",
      },
      { step: 6, name: "Approval", status: "pending", meta: "Pending" },
      { step: 7, name: "Implementation", status: "pending", meta: "Pending" },
    ],
    approvers: [],
    submittedDate: submittedAt,
    owner: change.owner ?? "Unassigned",
  };

  const report = await saveReport(
    change.id,
    detail,
    standardsFlags,
    guidanceChunks,
  );
  await updateChangeStatusAndRisk(
    change.id,
    opts.statusAfter ?? POST_ANALYSIS_STATUS,
    llmResult.impactLevel,
  );
  await logAuditEvent({
    changeId: change.id,
    source: "llm-analysis",
    dataVersion: report.id,
    detail: {
      impactLevel: llmResult.impactLevel,
      impactScore: llmResult.impactScore,
      standardsFlags,
    },
  });
  // Country plan: US/EU from the report, then affected SKUs + all other countries in bulk (never fails the analysis).
  await afterAnalysisSafely(change.id);
  progress.step("save", "Checking and saving the report", "done");

  return {
    reportId: report.id,
    changeId: change.id,
    detail,
    standardsFlags,
    citedGuidance: guidanceChunks,
  };
}

async function completeImpactAnalysis(
  prompt: string,
  progress: AnalysisProgress,
): Promise<LlmImpactPayload> {
  const ask = (p: string) =>
    chatCompleteStream(IMPACT_ANALYSIS_SYSTEM_PROMPT, p, {
      jsonMode: true,
      onDelta: (t) => progress.delta(t),
    });

  progress.step("ai", "AI is writing the assessment", "running");
  const first = parseImpactPayload(await ask(prompt));
  if (first.ok) {
    progress.step("ai", "AI is writing the assessment", "done");
    return first.data;
  }

  logger.warn("LLM returned an invalid impact analysis, retrying once", {
    error: first.error,
  });
  progress.reset(first.error);
  progress.step(
    "ai",
    "AI answer failed the check — rewriting",
    "running",
    first.error,
  );
  const retryPrompt =
    `${prompt}\n\nYour previous answer was rejected: ${first.error}\n` +
    `Return ONLY a JSON object with exactly the shape described above.`;
  const second = parseImpactPayload(await ask(retryPrompt));
  if (second.ok) {
    progress.step(
      "ai",
      "AI is writing the assessment",
      "done",
      "rewritten after a failed check",
    );
    return second.data;
  }

  progress.step("ai", "AI answer failed the check", "failed", second.error);
  throw new UpstreamServiceError(
    "LLM",
    `invalid impact analysis after retry — ${second.error}`,
  );
}

const norm = (v: string | null | undefined) =>
  (v ?? "").replace(/\s+/g, "").toUpperCase();

function verifyAffectedItems(
  items: LlmImpactPayload["affectedItems"],
  bom: { partNumber: string | null }[],
  certificates: { certNumber: string | null }[],
): ChangeRequestDetail["affectedItems"] {
  if (!items) return undefined;
  const parts = new Set(bom.map((b) => norm(b.partNumber)).filter(Boolean));
  const certs = new Set(
    certificates.map((c) => norm(c.certNumber)).filter(Boolean),
  );
  return {
    bomLines: items.bomLines.map((b) => ({
      ...b,
      verified: parts.has(norm(b.partNumber)),
    })),
    documents: items.documents,
    certificates: items.certificates.map((c) => ({
      ...c,
      verified: !!c.certNumber && certs.has(norm(c.certNumber)),
    })),
  };
}

function toMarkets(stored: string[] | null): Market[] {
  const known = (stored ?? []).filter((m): m is Market => m in MARKETS);
  return known.length ? known : [...ALL_MARKETS];
}

function isoDay(value: string | Date): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toISOString().slice(0, 10);
}

interface SourceResult extends Record<string, unknown> {
  source: string;
  ok: boolean;
}

export interface RegulatoryFacts extends Record<string, unknown> {
  openFDA?: SourceResult;
  ecfr?: SourceResult;
  eurLex?: SourceResult;
}

async function gatherRegulatoryFacts(
  product: Pick<
    Product,
    "name" | "model" | "riskClass" | "fdaProductCode" | "fdaSubmissionNumbers"
  >,
  markets: Market[],
  progress: AnalysisProgress,
): Promise<RegulatoryFacts> {
  const hasUS = markets.includes("US");
  const hasEU = markets.includes("EU");
  const openFdaPromise = !hasUS
    ? Promise.resolve(undefined)
    : safely(
        "openFDA",
        progress,
        "US FDA device records (openFDA)",
        async () => {
          const ids = parseSubmissionNumbers(product.fdaSubmissionNumbers);
          const lookups = {
            classification: () =>
              searchClassificationForProduct(
                product.name,
                product.fdaProductCode,
              ),
            submissions: () => search510kForProduct(product.name, ids.k),
            pma: () => searchPma(product.name, ids.p),
            registrationListing: () =>
              searchRegistrationListing(product.name, {
                kNumbers: ids.k,
                pNumbers: ids.p,
                productCode: product.fdaProductCode,
              }),
            recalls: () => searchRecalls(product.name),
            udi: () => searchUdi(product.name, product.model || undefined),
          };
          const names = Object.keys(lookups) as (keyof typeof lookups)[];
          const settled = await Promise.allSettled(
            names.map((n) => lookups[n]()),
          );

          const data: Record<string, unknown> = {};
          const failed: { lookup: string; error: string }[] = [];
          settled.forEach((r, i) => {
            if (r.status === "fulfilled") {
              data[names[i]] = r.value;
            } else {
              const error =
                r.reason instanceof Error ? r.reason.message : String(r.reason);
              failed.push({ lookup: names[i], error });
              data[names[i]] = { results: [], error }; // same shape as an empty result
            }
          });
          if (failed.length)
            logger.warn("openFDA: some lookups failed", { failed });
          if (failed.length === names.length) {
            throw new Error(
              `all openFDA lookups failed: ${failed.map((f) => `${f.lookup} (${f.error})`).join("; ")}`,
            );
          }
          return {
            matchedBy:
              ids.k.length || ids.p.length || product.fdaProductCode
                ? "fda-identifiers"
                : "product-name",
            ...data,
            failedLookups: failed,
          };
        },
        (r) => {
          const failed = r.failedLookups as { lookup: string; error: string }[];
          const total = 6;
          return failed.length
            ? `${total - failed.length} of ${total} lookups · failed: ${failed.map((f) => f.lookup).join(", ")}`
            : `${total} of ${total} lookups`;
        },
      );

  const [openFDA, ecfr, eurLex] = await Promise.all([
    openFdaPromise,
    !hasUS
      ? undefined
      : safely(
          "eCFR",
          progress,
          "US FDA regulation text (eCFR)",
          async () => {
            // Include the device's own classification regulation (e.g. 21 CFR 880.5725) from openFDA.
            const fda = (await openFdaPromise) as
              | {
                  classification?: {
                    results?: { regulation_number?: string }[];
                  };
                }
              | undefined;
            const regs = (fda?.classification?.results ?? [])
              .map((r) => r.regulation_number)
              .filter((r): r is string => !!r)
              .slice(0, 3);
            const requested = sectionsForRiskClass(product.riskClass, regs);
            const { sections, errors } = await getTitle21Sections(requested);
            if (!sections.length) {
              throw new Error(
                `no eCFR section could be retrieved: ${errors.map((e) => `${e.section} (${e.error})`).join("; ")}`,
              );
            }
            // `errors` stays in the snapshot + audit log so a missing section is traceable.
            return { requested, sections, errors };
          },
          (r) => {
            const got = (r.sections as { citation: string }[])
              .map((x) => x.citation)
              .join(", ");
            const missing = (r.errors as { section: string }[]).map(
              (x) => x.section,
            );
            return missing.length
              ? `${got} · not retrieved: ${missing.join(", ")}`
              : got;
          },
        ),
    !hasEU
      ? undefined
      : safely(
          "EUR-Lex",
          progress,
          "EU MDR regulation text (EUR-Lex)",
          async () => {
            const requestedAnnexSections = defaultMdrAnnexSections();
            const [articles, annexSections] = await Promise.all([
              getMdrArticles(defaultMdrArticles()),
              getMdrAnnexSections(requestedAnnexSections),
            ]);
            const got = new Set(annexSections.map((a) => a.citation));
            const missingAnnexSections = requestedAnnexSections.filter(
              (ref) => !got.has(annexCitation(ref) ?? ""),
            );
            return {
              articles: [...articles, ...annexSections],
              missingAnnexSections,
            };
          },
          (r) => {
            const arts = r.articles as { sourceLabel?: string }[];
            const n = arts.length;
            const missing = r.missingAnnexSections as string[];
            const src = arts[0]?.sourceLabel ? ` · ${arts[0].sourceLabel}` : "";
            return `${n} article(s)/annex section(s)${src}${missing.length ? ` · not found: Annex ${missing.join(", ")}` : ""}`;
          },
        ),
  ]);
  return { openFDA, ecfr, eurLex };
}

function scopeAuthorities<T extends { authority?: string; region?: string }>(
  authorities: T[] | undefined,
  markets: Market[],
): T[] {
  const rows = authorities ?? [];
  const scoped = rows.filter((a) => {
    const m = marketOfAuthority(a);
    return m === null || markets.includes(m);
  });
  return scoped.length ? scoped : rows;
}

const NO_SUBMISSION = "No submission — document to file";
const NEEDS_REVIEW = "Needs RA review";

function guardDecisions(
  decisions: RegulatoryDecision[],
  markets: Market[],
  facts: RegulatoryFacts,
): RegulatoryDecision[] {
  const ruleTextMissing = (m: Market | null): string | null => {
    if (m === "US" && !facts.ecfr?.ok)
      return "US rule text (eCFR) could not be retrieved";
    if (m === "EU" && !facts.eurLex?.ok)
      return "EU MDR text (EUR-Lex) could not be retrieved";
    return null;
  };

  const out = decisions.map((d) => {
    if (d.decision !== NO_SUBMISSION) return d;
    const reasons = [
      d.decisionPath.some((q) => q.answer === "Unclear") &&
        "one or more decision questions are unclear",
      ruleTextMissing(marketOfAuthority(d)),
    ].filter((r): r is string => !!r);
    if (!reasons.length) return d;
    return {
      ...d,
      decision: NEEDS_REVIEW,
      guardNote: `AI suggested "${NO_SUBMISSION}", changed to "${NEEDS_REVIEW}" because ${reasons.join(" and ")}.`,
    } as RegulatoryDecision;
  });

  for (const m of markets) {
    if (out.some((d) => marketOfAuthority(d) === m)) continue;
    out.push({
      authority: MARKETS[m].authority,
      region: MARKETS[m].region,
      decision: NEEDS_REVIEW,
      pathway: "",
      rationale: "",
      decisionPath: [],
      guardNote: "The AI did not return a verdict for this market.",
    });
  }
  return out;
}

async function safely(
  source: string,
  progress: AnalysisProgress,
  label: string,
  fn: () => Promise<Record<string, unknown>>,
  detail?: (r: Record<string, unknown>) => string | undefined,
): Promise<SourceResult> {
  const key = `src:${source}`;
  progress.step(key, label, "running");
  try {
    const r = await fn();
    progress.step(key, label, "done", detail?.(r));
    return { source, ok: true, ...r };
  } catch (err) {
    progress.step(
      key,
      label,
      "failed",
      "not available — continuing without it",
    );
    logger.warn(`${source} lookup failed, continuing without it`, {
      error: String(err),
    });
    return {
      source,
      ok: false,
      note: "Live lookup failed or returned no data.",
      error: String(err),
    };
  }
}

function mergeStandardsFlags(
  keywordFlags: StandardsFlag[],
  llmFlags: StandardsFlag[] | undefined,
): StandardsFlag[] {
  const seen = new Set<string>();
  const merged: StandardsFlag[] = [];
  for (const flag of [...keywordFlags, ...(llmFlags ?? [])]) {
    if (seen.has(flag.standard)) continue;
    seen.add(flag.standard);
    merged.push(flag);
  }
  return merged;
}
