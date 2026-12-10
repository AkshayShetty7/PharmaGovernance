import { Router } from "express";
import { z } from "zod";
import {
  deleteItem,
  deleteQuery,
  getList,
  getOne,
  patchDetails,
  patchItem,
  postAnswers,
  postItem,
  postLetter,
  postPrediction,
  postSave,
} from "../controllers/regulatorQueryController.js";
import { analysisLimiter, uploadLimiter } from "../middleware/rateLimit.js";
import { uploadSingleFile } from "../middleware/uploadDocuments.js";
import { validate } from "../middleware/validateRequest.js";

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const predictSchema = z
  .object({
    productId: uuid,
    market: z.enum(["US", "EU"]),
    count: z.number().int().min(3).max(15).optional(),
  })
  .strict();
const detailsSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    regulatorReference: z.string().max(120).nullable().optional(),
    receivedOn: date.nullable().optional(),
    dueOn: date.nullable().optional(),
  })
  .strict();
const answersSchema = z.object({ itemIds: z.array(uuid).max(40).optional() }).strict();
const itemSchema = z
  .object({
    question: z.string().trim().min(4, "Type the question").max(8000),
    topic: z.string().trim().max(80).nullable().optional(),
  })
  .strict();
const itemPatchSchema = z
  .object({
    question: z.string().trim().min(4).max(8000).optional(),
    topic: z.string().trim().max(80).nullable().optional(),
    answer: z.string().max(30000).optional(),
    reviewed: z.boolean().optional(),
  })
  .strict();
const saveSchema = z
  .object({
    savedBy: z.string().trim().min(1, "Enter your name").max(120),
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict();

export const regulatorQueryRoutes = Router();

regulatorQueryRoutes.get("/", getList);
// Respond: upload (field "file") and/or paste the regulator's letter.
regulatorQueryRoutes.post("/letter", uploadLimiter, uploadSingleFile, postLetter);
// Prepare: AI-predicted questions from the device's documents.
regulatorQueryRoutes.post("/predict", analysisLimiter, validate(predictSchema), postPrediction);

regulatorQueryRoutes.get("/:queryId", getOne);
regulatorQueryRoutes.patch("/:queryId", validate(detailsSchema), patchDetails);
regulatorQueryRoutes.delete("/:queryId", deleteQuery);
regulatorQueryRoutes.post("/:queryId/answers", analysisLimiter, validate(answersSchema), postAnswers);
regulatorQueryRoutes.post("/:queryId/items", validate(itemSchema), postItem);
regulatorQueryRoutes.patch("/:queryId/items/:itemId", validate(itemPatchSchema), patchItem);
regulatorQueryRoutes.delete("/:queryId/items/:itemId", deleteItem);
regulatorQueryRoutes.post("/:queryId/save", validate(saveSchema), postSave);
