import { Router } from "express";
import {
  getCertification,
  getCertifications,
  getReassessment,
  postReassessment,
} from "../controllers/certificationController.js";
import { analysisLimiter } from "../middleware/rateLimit.js";

export const certificationRoutes = Router();

certificationRoutes.get("/", getCertifications);
certificationRoutes.get("/:certId", getCertification);
certificationRoutes.get("/:certId/reassessment", getReassessment);
certificationRoutes.post("/:certId/reassessment", analysisLimiter, postReassessment);
