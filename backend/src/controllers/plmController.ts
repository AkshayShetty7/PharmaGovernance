import { timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { config } from "../config.js";
import { AppError } from "../utils/errors.js";
import {
  getPlmSettings,
  ingestNotice,
  listPlmNotices,
  pullFromPlm,
  startAssessment,
  updatePlmSettings,
} from "../services/plmService.js";
import type { PlmNoticeInput } from "../plm/plmConnector.js";

const handle =
  (fn: (req: Request) => Promise<unknown>, status = 200) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(status).json(await fn(req));
    } catch (err) {
      next(err);
    }
  };

export const getNotices = handle(() => listPlmNotices());
export const postPull = handle(() => pullFromPlm());
export const postAssess = handle((req) =>
  startAssessment(
    req.params.noticeId,
    req.body?.productId || undefined,
    "manual",
  ),
);
export const getSettings = handle(() => getPlmSettings());
export const patchSettings = handle((req) => updatePlmSettings(req.body));

/** Rejects intake calls without the shared PLM token (and when no token is configured). */
export function requirePlmToken(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  const expected = config.plm.webhookToken;
  if (!expected) {
    next(
      new AppError(
        "The PLM intake endpoint is switched off. Set PLM_WEBHOOK_TOKEN to enable it.",
        503,
      ),
    );
    return;
  }
  const given = String(req.header("x-plm-token") ?? "");
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    next(new AppError("Invalid or missing X-PLM-Token.", 401));
    return;
  }
  next();
}

/** A PLM system posts a change notice here (already validated). 201 = new, 200 = already received. */
export async function postNotice(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const { notice, created } = await ingestNotice(
      "webhook",
      req.body as PlmNoticeInput,
    );
    res.status(created ? 201 : 200).json(notice);
  } catch (err) {
    next(err);
  }
}
