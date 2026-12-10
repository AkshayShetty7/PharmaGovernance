import { Router } from "express";
import { z } from "zod";
import {
  getChangeRequest,
  getChangeRequestAttachments,
  getChangeRequestAuditLog,
  getChangeRequestStatus,
  getChangeRequestEvents,
  getSubmissions,
  postGenerateSubmission,
  postSubmissionDraft,
  postRecordSubmission,
  postReanalyse,
  postDetectProduct,
  postReviewRequest,
  deleteChangeRequest,
  getChangeRequests,
  postChangeRequest,
} from "../controllers/changeController.js";
import {
  deleteCountryAction,
  getChangeSearch,
  getCountries,
  getFlow,
  patchCountry,
  patchCountryAction,
  patchSku,
  getSkus,
  getScope,
  postReassessAll,
  postBulkCountries,
  postCountryAction,
} from "../controllers/countryController.js";
import {
  getDoc,
  getDocs,
  postDoc,
  postGenerate,
} from "../controllers/generatedDocumentController.js";
import {
  getApprovalDocs,
  getLinks,
  getSharedParts,
  postLinkedChanges,
  postRelatedEffects,
} from "../controllers/componentDependencyController.js";
import {
  ACTION_STATUSES,
  ASSESSMENT_LEVELS,
  ASSESSMENT_STATUSES,
  IMPACTS,
} from "../utils/countries.js";
import { validate } from "../middleware/validateRequest.js";
import {
  uploadDocuments,
  uploadSingleFile,
} from "../middleware/uploadDocuments.js";
import { analysisLimiter, detectLimiter } from "../middleware/rateLimit.js";

export const changeRoutes = Router();

const createChangeSchema = z.object({
  productId: z.string().uuid().optional().or(z.literal("")),
  changeType: z.string().max(50).optional(),
  title: z.string().max(200).optional(),
  changeDescription: z.string().max(20_000).default(""),
  owner: z.string().optional(),
  targetMarkets: z
    .union([z.string().max(20), z.array(z.string().max(5)).max(5)])
    .optional(),
});

const detectSchema = z.object({ text: z.string().min(3).max(20_000) });

const submissionDraftSchema = z.object({
  content: z.string().max(200_000).optional(),
  origin: z.enum(["written", "edited"]).optional(),
});

const recordSubmissionSchema = z.object({
  reference: z.string().trim().min(2).max(200), // e.g. CDRH Portal / eSTAR or notified-body reference
  submittedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  submittedBy: z.string().trim().min(2).max(200),
});

const reanalyseSchema = z.object({ reason: z.string().max(2000).optional() });

const reviewSchema = z.object({
  action: z.enum(["review", "approval"]),
  assignee: z.string().max(200).optional(),
  note: z.string().max(2000).optional(),
});

// --- Country plan (country assessments, timelines, RA actions) ---
const isoDateOrNull = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .nullable()
  .optional()
  .or(z.literal("").transform(() => null));
const daysOrNull = z.number().int().min(0).max(3650).nullable().optional();
const textOrNull = (max: number) => z.string().max(max).nullable().optional();

const countryPatchSchema = z
  .object({
    impact: z.enum(IMPACTS).optional(),
    resetToAi: z.boolean().optional(),
    assessmentLevel: z.enum(ASSESSMENT_LEVELS).nullable().optional(),
    rationale: textOrNull(4000),
    status: z.enum(ASSESSMENT_STATUSES).optional(),
    plannedStart: isoDateOrNull,
    prepDays: daysOrNull,
    haApprovalDays: daysOrNull,
    notes: textOrNull(4000),
  })
  .strict();

const actionFields = {
  title: z.string().trim().min(2).max(300),
  actionType: textOrNull(100),
  owner: textOrNull(200),
  dueDate: isoDateOrNull,
  status: z.enum(ACTION_STATUSES).optional(),
  notes: textOrNull(4000),
};
const bulkCountriesSchema = z
  .object({
    impact: z.enum(["No impact", "Internal action only"]),
    rationale: z
      .string()
      .trim()
      .min(10, "Explain the decision in at least 10 characters")
      .max(4000),
  })
  .strict();

const actionCreateSchema = z.object(actionFields).strict();
const actionPatchSchema = z.object(actionFields).partial().strict();

changeRoutes.get("/search", getChangeSearch);
const generateDocsSchema = z
  .object({
    types: z.array(z.string().max(40)).min(1).max(20),
    confirmNotApplicable: z.boolean().optional(),
  })
  .strict();
const saveDocSchema = z
  .object({ content: z.string().min(1).max(300_000) })
  .strict();
changeRoutes.get("/:id/generated-documents", getDocs);
changeRoutes.post(
  "/:id/generated-documents/generate",
  analysisLimiter,
  validate(generateDocsSchema),
  postGenerate,
);
changeRoutes.get("/:id/generated-documents/:type", getDoc);
changeRoutes.post(
  "/:id/generated-documents/:type",
  validate(saveDocSchema),
  postDoc,
);

changeRoutes.get("/:id/flow", getFlow); // end-to-end journey (PLM → assessment → countries → actions → documents)
changeRoutes.get("/:id/countries", getCountries);
changeRoutes.post(
  "/:id/countries/assess-all",
  analysisLimiter,
  postReassessAll,
);
changeRoutes.get("/:id/skus", getSkus);
changeRoutes.get("/:id/sku-scope", getScope); // part → SKUs → countries (tab 1)
changeRoutes.get("/:id/shared-parts", getSharedParts);
changeRoutes.get("/:id/links", getLinks);
changeRoutes.get("/:id/approval-documents", getApprovalDocs); // documents to send for approval
changeRoutes.post(
  "/:id/linked-changes",
  analysisLimiter,
  validate(
    z
      .object({
        productIds: z
          .array(z.string().uuid())
          .min(1, "Select at least one product")
          .max(10),
        createdBy: z.string().trim().max(120).nullable().optional(),
      })
      .strict(),
  ),
  postLinkedChanges,
);
changeRoutes.post("/:id/related-effects", analysisLimiter, postRelatedEffects);
changeRoutes.patch(
  "/:id/skus/:skuId",
  validate(z.object({ inScope: z.boolean() }).strict()),
  patchSku,
);
changeRoutes.post(
  "/:id/countries/bulk-not-assessed",
  validate(bulkCountriesSchema),
  postBulkCountries,
);
changeRoutes.patch(
  "/:id/countries/:country",
  validate(countryPatchSchema),
  patchCountry,
);
changeRoutes.post(
  "/:id/countries/:country/actions",
  validate(actionCreateSchema),
  postCountryAction,
);
changeRoutes.patch(
  "/:id/countries/:country/actions/:actionId",
  validate(actionPatchSchema),
  patchCountryAction,
);
changeRoutes.delete(
  "/:id/countries/:country/actions/:actionId",
  deleteCountryAction,
);

changeRoutes.get("/", getChangeRequests);
changeRoutes.post(
  "/detect-product",
  detectLimiter,
  validate(detectSchema),
  postDetectProduct,
);
changeRoutes.get("/:id", getChangeRequest);
changeRoutes.get("/:id/status", getChangeRequestStatus);
changeRoutes.get("/:id/events", getChangeRequestEvents); // live progress (Server-Sent Events)
changeRoutes.post(
  "/:id/reanalyse",
  analysisLimiter,
  validate(reanalyseSchema),
  postReanalyse,
);
changeRoutes.get("/:id/audit-log", getChangeRequestAuditLog);
changeRoutes.get("/:id/attachments", getChangeRequestAttachments);
changeRoutes.post(
  "/:id/review-request",
  validate(reviewSchema),
  postReviewRequest,
);
// Regulator documents per market (US | EU)
changeRoutes.get("/:id/submissions", getSubmissions);
changeRoutes.post(
  "/:id/submissions/:market/generate",
  analysisLimiter,
  postGenerateSubmission,
);
changeRoutes.post(
  "/:id/submissions/:market",
  uploadSingleFile,
  validate(submissionDraftSchema),
  postSubmissionDraft,
);
changeRoutes.post(
  "/:id/submissions/:market/record",
  validate(recordSubmissionSchema),
  postRecordSubmission,
);
changeRoutes.delete("/:id", deleteChangeRequest);
changeRoutes.post(
  "/",
  analysisLimiter,
  uploadDocuments,
  validate(createChangeSchema),
  postChangeRequest,
);
