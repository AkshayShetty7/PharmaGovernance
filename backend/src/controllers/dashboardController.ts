import type { Request, Response, NextFunction } from "express";
import {
  getChangesByProductLine,
  getChangesByRisk,
  getChangesByStatus,
  getDashboardStats,
  getImpactByAuthority,
} from "../services/dashboardService.js";

export async function getDashboard(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const [stats, byProductLine, byStatus, byRisk, byAuthority] =
      await Promise.all([
        getDashboardStats(),
        getChangesByProductLine(),
        getChangesByStatus(),
        getChangesByRisk(),
        getImpactByAuthority(),
      ]);
    res.json({ stats, byProductLine, byStatus, byRisk, byAuthority });
  } catch (err) {
    next(err);
  }
}
