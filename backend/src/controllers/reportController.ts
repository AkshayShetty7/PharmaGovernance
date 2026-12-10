import type { Request, Response, NextFunction } from "express";
import { listReports } from "../repository/reportRepository.js";
import { getComplianceValidationReport } from "../services/reportAggregationService.js";

export async function getReports(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await listReports());
  } catch (err) {
    next(err);
  }
}

/** Compliance Validation results aggregated across products (read-only). */
export async function getComplianceReport(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await getComplianceValidationReport());
  } catch (err) {
    next(err);
  }
}

