import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { COUNTRY_CODES, IMPACTS } from "../utils/countries.js";
import { ValidationError } from "../utils/errors.js";
import { getChangeFlow } from "../services/changeFlowService.js";
import {
  addCountryAction,
  bulkSetNotAssessed,
  getChangeSkus,
  getSkuScope,
  getCountryPlan,
  reassessAllCountries,
  setSkuInScope,
  removeCountryAction,
  searchChangeRequests,
  updateCountryAction,
  updateCountryAssessment,
} from "../services/countryAssessmentService.js";

type Handler = (req: Request) => Promise<unknown>;

const handle =
  (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await fn(req));
    } catch (err) {
      next(err);
    }
  };

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

// Parsed here rather than with validate(): req.query is read-only in newer Express versions.
const searchQuerySchema = z.object({
  q: text(200),
  productLine: text(200),
  owner: text(200),
  status: text(50),
  risk: z
    .enum(["High", "Medium", "Low"])
    .optional()
    .or(z.literal("").transform(() => undefined)),
  country: z
    .enum(COUNTRY_CODES as [string, ...string[]])
    .optional()
    .or(z.literal("").transform(() => undefined)),
  impact: z
    .enum(IMPACTS)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  from: isoDate.optional().or(z.literal("").transform(() => undefined)),
  to: isoDate.optional().or(z.literal("").transform(() => undefined)),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const getChangeSearch = handle((req) => {
  const parsed = searchQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; "),
    );
  }
  return searchChangeRequests(parsed.data);
});
export const getFlow = handle((req) => getChangeFlow(req.params.id));
export const getCountries = handle((req) => getCountryPlan(req.params.id));
export const patchCountry = handle((req) =>
  updateCountryAssessment(req.params.id, req.params.country, req.body),
);
export const postBulkCountries = handle((req) =>
  bulkSetNotAssessed(req.params.id, req.body),
);
export const postCountryAction = handle((req) =>
  addCountryAction(req.params.id, req.params.country, req.body),
);
export const patchCountryAction = handle((req) =>
  updateCountryAction(
    req.params.id,
    req.params.country,
    req.params.actionId,
    req.body,
  ),
);
export const deleteCountryAction = handle((req) =>
  removeCountryAction(req.params.id, req.params.country, req.params.actionId),
);

// --- Point 4: scale ---
export const postReassessAll = handle((req) =>
  reassessAllCountries(req.params.id),
);
export const getSkus = handle((req) => getChangeSkus(req.params.id));
export const patchSku = handle((req) =>
  setSkuInScope(req.params.id, req.params.skuId, req.body.inScope),
);
export const getScope = handle((req) => getSkuScope(req.params.id));
