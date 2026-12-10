import { Router } from "express";
import { z } from "zod";
import {
  getProduct,
  getProductRegulatorySnapshots,
  getProducts,
  postProduct,
} from "../controllers/productController.js";
import {
  getDossier,
  patchProduct,
  postBom,
  postCertificate,
  patchCertificate,
  patchDocumentReview,
  postDocuments,
  removeCertificate,
  removeDocument,
} from "../controllers/productDossierController.js";
import {
  deleteBlock,
  getBlocks,
  getProductSkuList,
  putBlock,
} from "../controllers/generatedDocumentController.js";
import { validate } from "../middleware/validateRequest.js";
import {
  uploadDossierDocuments,
  uploadSingleFile,
} from "../middleware/uploadDocuments.js";
import { uploadLimiter } from "../middleware/rateLimit.js";

export const productRoutes = Router();

const optionalText = (max = 500) => z.string().max(max).optional().nullable();

const productFields = {
  name: z.string().min(1).max(200),
  model: z.string().max(200).default(""),
  version: z.string().max(100).default(""),
  productLine: z.string().max(200).default(""),
  riskClass: z.string().max(50).default(""),
  markets: z.string().max(500).default(""),
  currentSpec: optionalText(20_000),
  currentClassification: optionalText(2_000),
  fdaProductCode: z
    .string()
    .regex(/^[A-Za-z]{3}$/, "FDA product codes are 3 letters, e.g. DSA")
    .optional()
    .nullable()
    .or(z.literal("")),
  fdaSubmissionNumbers: optionalText(500),
  udiDi: optionalText(100),
};

const createProductSchema = z.object(productFields);
const updateProductSchema = z.object(productFields).partial();

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .optional()
  .or(z.literal(""));

const countryCodeField = z
  .string()
  .regex(/^[A-Za-z]{2}$|^GLOBAL$/i, "Use a 2-letter geography code (US, EU, UK, …) or GLOBAL")
  .optional()
  .nullable()
  .or(z.literal(""));
const renewalPathwayField = z
  .enum(["Renewal", "Recertification", "Resubmission", "None"])
  .optional()
  .nullable()
  .or(z.literal(""));

const certificateSchema = z.object({
  certType: z.string().min(1).max(100),
  countryCode: countryCodeField,
  renewalPathway: renewalPathwayField,
  authority: optionalText(200),
  certNumber: optionalText(100),
  issuedOn: isoDate,
  expiresOn: isoDate,
  status: z
    .enum(["Active", "Expired", "Suspended", "Withdrawn"])
    .default("Active"),
  notes: optionalText(2000),
});

/** Tracking fields of an existing certificate (geography, renewal pathway, expiry, status). */
const certificatePatchSchema = z
  .object({
    countryCode: countryCodeField,
    renewalPathway: renewalPathwayField,
    expiresOn: isoDate.nullable(),
    status: z.enum(["Active", "Expired", "Suspended", "Withdrawn"]).optional(),
    notes: optionalText(2000),
  })
  .strict();

productRoutes.get("/", getProducts);
productRoutes.post("/", validate(createProductSchema), postProduct);
productRoutes.get("/:id", getProduct);
productRoutes.patch("/:id", validate(updateProductSchema), patchProduct);
productRoutes.get("/:id/regulatory-snapshots", getProductRegulatorySnapshots);

productRoutes.get("/:id/dossier", getDossier);

// Shared content blocks reused in every generated document ("write once, reuse everywhere")
const blockSchema = z
  .object({ content: z.string().trim().min(1).max(20_000) })
  .strict();
productRoutes.get("/:id/content-blocks", getBlocks);
productRoutes.put("/:id/content-blocks/:key", validate(blockSchema), putBlock);
productRoutes.delete("/:id/content-blocks/:key", deleteBlock);

productRoutes.get("/:id/skus", getProductSkuList);
productRoutes.post("/:id/bom", uploadLimiter, uploadSingleFile, postBom);
productRoutes.post(
  "/:id/certificates",
  uploadLimiter,
  uploadSingleFile,
  validate(certificateSchema),
  postCertificate,
);
productRoutes.patch(
  "/:id/certificates/:certId",
  validate(certificatePatchSchema),
  patchCertificate,
);
productRoutes.delete("/:id/certificates/:certId", removeCertificate);
productRoutes.post(
  "/:id/documents",
  uploadLimiter,
  uploadDossierDocuments,
  postDocuments,
);
productRoutes.delete("/:id/documents/:docId", removeDocument);

/** Document review: record the last review date, change the review cycle, add a note. */
const documentReviewSchema = z
  .object({
    lastReviewedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
      .refine((d) => d <= new Date().toISOString().slice(0, 10), "Review date can't be in the future")
      .optional()
      .nullable()
      .or(z.literal("")),
    reviewCycle: z
      .enum(["Quarterly", "Annual", "Biennial", "On change"])
      .optional()
      .nullable()
      .or(z.literal("")),
    reviewNote: optionalText(1000),
  })
  .strict();
productRoutes.patch(
  "/:id/documents/:docId/review",
  validate(documentReviewSchema),
  patchDocumentReview,
);
