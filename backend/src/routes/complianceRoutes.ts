import { Router } from "express";
import { z } from "zod";
import {
  deleteValidation,
  getAllValidations,
  getMeta,
  getOneValidation,
  getProductValidations,
  getProducts,
  postChecklist,
  postIntake,
  postSaveValidation,
  postValidation,
} from "../controllers/complianceController.js";
import { analysisLimiter, uploadLimiter } from "../middleware/rateLimit.js";
import { uploadIntakeFiles } from "../middleware/uploadDocuments.js";
import { validate } from "../middleware/validateRequest.js";

const characteristicsSchema = z
  .object({
    characteristics: z.record(z.string(), z.boolean()).nullable().optional(),
    policy: z.enum(["US-FDA", "EU-MDR"]).optional(),
    deviceClass: z.string().max(30).nullable().optional(),
    intake: z
      .object({
        created: z.boolean(),
        matchedBy: z.string().nullable(),
        documents: z
          .array(
            z.object({
              documentId: z.string().uuid().optional(),
              fileName: z.string().max(300),
              docType: z.string().max(100),
              status: z.string().max(30),
              typedBy: z.string().max(20),
            }),
          )
          .max(500),
      })
      .nullable()
      .optional(),
    documentIds: z.array(z.string().uuid()).max(500).nullable().optional(),
  })
  .strict();

const saveSchema = z
  .object({
    savedBy: z.string().trim().min(1, "Enter your name").max(120),
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict();

export const complianceRoutes = Router();

complianceRoutes.get("/meta", getMeta);
complianceRoutes.post("/intake", uploadLimiter, uploadIntakeFiles, postIntake);
complianceRoutes.get("/products", getProducts);
complianceRoutes.post(
  "/products/:productId/checklist",
  validate(characteristicsSchema),
  postChecklist,
);
complianceRoutes.get("/products/:productId/validations", getProductValidations);
complianceRoutes.post(
  "/products/:productId/validations",
  analysisLimiter,
  validate(characteristicsSchema),
  postValidation,
);
complianceRoutes.get("/validations", getAllValidations);
complianceRoutes.get("/validations/:validationId", getOneValidation);
complianceRoutes.post(
  "/validations/:validationId/save",
  validate(saveSchema),
  postSaveValidation,
);
complianceRoutes.delete("/validations/:validationId", deleteValidation);
