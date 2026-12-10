import { Router } from "express";
import { z } from "zod";
import {
  getNotices,
  getSettings,
  patchSettings,
  postAssess,
  postNotice,
  postPull,
  requirePlmToken,
} from "../controllers/plmController.js";
import { validate } from "../middleware/validateRequest.js";
import { analysisLimiter } from "../middleware/rateLimit.js";

export const plmRoutes = Router();

const text = (max: number) => z.string().trim().max(max).nullable().optional();

const noticeSchema = z
  .object({
    externalId: z.string().trim().min(2).max(100),
    title: z.string().trim().min(3).max(300),
    description: z.string().max(15_000).default(""),
    reason: text(2000),
    category: text(100),
    plmState: text(100),
    requestedBy: text(200),
    needDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
      .nullable()
      .optional(),
    affectedItems: z
      .array(
        z.object({
          partNumber: z.string().trim().min(1).max(100),
          name: text(300),
          fromRevision: text(50),
          toRevision: text(50),
          change: text(1000),
        }),
      )
      .max(500)
      .default([]),
  })
  .strict();

const assessSchema = z.object({
  productId: z.string().uuid().optional().or(z.literal("")),
});
const settingsSchema = z.object({ autoAssess: z.boolean() }).strict();

plmRoutes.get("/change-notices", getNotices);
plmRoutes.post(
  "/change-notices",
  requirePlmToken,
  validate(noticeSchema),
  postNotice,
);
plmRoutes.post("/pull", postPull);
plmRoutes.post(
  "/change-notices/:noticeId/assess",
  analysisLimiter,
  validate(assessSchema),
  postAssess,
);
plmRoutes.get("/settings", getSettings);
plmRoutes.patch("/settings", validate(settingsSchema), patchSettings);
