import { Router } from "express";
import { z } from "zod";
import {
  getOverview,
  postBulkGenerate,
} from "../controllers/generatedDocumentController.js";
import { validate } from "../middleware/validateRequest.js";
import { analysisLimiter } from "../middleware/rateLimit.js";

export const documentRoutes = Router();

const bulkSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            changeId: z.string().min(1).max(60),
            types: z.array(z.string().max(40)).min(1).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(200),
    confirmNotApplicable: z.boolean().optional(),
  })
  .strict();

documentRoutes.get("/overview", getOverview);
documentRoutes.post(
  "/generate",
  analysisLimiter,
  validate(bulkSchema),
  postBulkGenerate,
);
