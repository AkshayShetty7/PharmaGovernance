import { Router } from "express";
import {
  getComplianceReport,
  getReports,
} from "../controllers/reportController.js";

export const reportRoutes = Router();
reportRoutes.get("/", getReports);
reportRoutes.get("/compliance", getComplianceReport);
