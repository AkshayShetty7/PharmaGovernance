import type { NextFunction, Request, Response } from "express";
import {
  createLinkedChanges,
  getChangeLinks,
  getComponentImpact,
  getSharedComponentImpact,
  listComponents,
  suggestRelatedEffects,
} from "../services/componentDependencyService.js";
import { getApprovalPackage } from "../services/approvalPackageService.js";

type Handler = (req: Request) => Promise<unknown>;
const handle = (fn: Handler, status = 200) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(status).json(await fn(req));
  } catch (err) {
    next(err);
  }
};

export const getSharedParts = handle((req) => getSharedComponentImpact(String(req.params.id)));

export const postLinkedChanges = handle(
  (req) => createLinkedChanges(String(req.params.id), req.body.productIds as string[], req.body.createdBy ?? null),
  201,
);

export const getLinks = handle((req) => getChangeLinks(String(req.params.id)));

/** AI-suggested knock-on effects inside the changed product (button-triggered). */
export const postRelatedEffects = handle((req) => suggestRelatedEffects(String(req.params.id)));

/** Components (BOM parts) shared by several products, or matching ?q=. */
export const getComponentList = handle((req) =>
  listComponents(typeof req.query.q === "string" ? req.query.q.slice(0, 100) : null),
);

/** Products using a component + their SKUs, countries, documents, certifications, compliance status. */
export const getComponentImpactView = handle((req) => getComponentImpact(String(req.params.partNumber).slice(0, 100)));

/** Documents to send for approval: per country that needs a filing / notification, plus supporting documents. */
export const getApprovalDocs = handle((req) => getApprovalPackage(String(req.params.id)));
