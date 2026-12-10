import type { NextFunction, Request, Response } from "express";
import {
  getCertificationDetail,
  getCertificationTracking,
  getRenewalReassessment,
  runRenewalReassessment,
} from "../services/certificationService.js";
import { ValidationError } from "../utils/errors.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const certId = (req: Request) => {
  const v = String(req.params.certId);
  if (!UUID.test(v)) throw new ValidationError("Invalid certId");
  return v;
};

type Handler = (req: Request) => Promise<unknown>;
const handle =
  (fn: Handler, status = 200) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(status).json(await fn(req));
    } catch (err) {
      next(err);
    }
  };

/** Dashboard: KPIs, all tracked certifications (by geography), upcoming renewals. */
export const getCertifications = handle(() => getCertificationTracking());

export const getCertification = handle((req) => getCertificationDetail(certId(req)));

/** Latest renewal reassessment (or ?validationId=) with gaps and previous-vs-current comparison. */
export const getReassessment = handle((req) => {
  const vid = typeof req.query.validationId === "string" ? req.query.validationId : null;
  if (vid && !UUID.test(vid)) throw new ValidationError("Invalid validationId");
  return getRenewalReassessment(certId(req), vid);
});

/** Starts the existing Compliance Validation for this certificate (stored as a Draft run). */
export const postReassessment = handle((req) => runRenewalReassessment(certId(req)), 201);
