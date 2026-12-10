import type { NextFunction, Request, Response } from "express";
import { listProducts } from "../repository/productRepository.js";
import {
  listCertificates,
  listDocuments,
} from "../repository/productDossierRepository.js";
import {
  deleteDraftValidation,
  getValidation,
  latestPerProduct,
  listValidations,
  saveValidation,
} from "../repository/complianceRepository.js";
import {
  getChecklist,
  runValidation,
} from "../services/complianceValidationService.js";
import { intake } from "../services/complianceIntakeService.js";
import {
  CHARACTERISTIC_LABELS,
  COMPLIANCE_CERT_TYPES,
  COMPLIANCE_DOC_TYPES,
  DEFAULT_CHARACTERISTICS,
  POLICIES,
  STANDARDS_DISCLAIMER,
  parsePolicy,
  rulesFor,
} from "../compliance/rules.js";
import { ValidationError } from "../utils/errors.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (req: Request, name: string) => {
  const v = String(req.params[name]);
  if (!UUID.test(v)) throw new ValidationError(`Invalid ${name}`);
  return v;
};

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const SOURCES = {
  "US-FDA": {
    live: [
      "eCFR — Title 21 CFR (current text)",
      "openFDA — classification, 510(k), PMA, recalls",
    ],
    local: ["FDA guidance documents (local set, not live)"],
  },
  "EU-MDR": {
    live: ["EUR-Lex — Regulation (EU) 2017/745 (MDR) articles and annexes"],
    local: ["EU / MDCG guidance documents (local set, not live)"],
  },
};

/** Lists and labels the UI needs: policies, document types, device profile, checklist rules. */
export const getMeta = wrap(async (_req, res) => {
  const rules = (p: "US-FDA" | "EU-MDR") =>
    rulesFor(p).map((r) => ({
      key: r.key,
      label: r.label,
      docTypes: r.docTypes,
      certTypes: r.certTypes ?? [],
      // regex source, so the page can suggest a document type from a file name
      keywords: r.fileKeywords.source,
    }));
  res.json({
    policies: POLICIES,
    docTypes: COMPLIANCE_DOC_TYPES,
    certTypes: COMPLIANCE_CERT_TYPES,
    characteristics: Object.entries(CHARACTERISTIC_LABELS).map(
      ([key, label]) => ({
        key,
        label,
        default:
          DEFAULT_CHARACTERISTICS[key as keyof typeof DEFAULT_CHARACTERISTICS],
      }),
    ),
    rules: { "US-FDA": rules("US-FDA"), "EU-MDR": rules("EU-MDR") },
    sources: { ...SOURCES, standards: STANDARDS_DISCLAIMER },
  });
});

/** Products with their latest validation result. */
export const getProducts = wrap(async (_req, res) => {
  const [products, latest] = await Promise.all([
    listProducts(),
    latestPerProduct(),
  ]);
  res.json(
    products.map((p) => ({
      id: p.id,
      name: p.name,
      model: p.model,
      riskClass: p.riskClass,
      fdaProductCode: p.fdaProductCode ?? null,
      latest: latest.get(p.id) ?? null,
    })),
  );
});

/** Files on record + the required-document checklist for the given policy and device profile. */
export const postChecklist = wrap(async (req, res) => {
  const productId = id(req, "productId");
  const policy = parsePolicy(req.body?.policy);
  const [result, documents, certificates] = await Promise.all([
    getChecklist(
      productId,
      req.body?.characteristics ?? null,
      policy,
      req.body?.deviceClass ?? null,
    ),
    listDocuments(productId),
    listCertificates(productId),
  ]);
  res.json({ ...result, documents, certificates });
});

export const postIntake = wrap(async (req, res) => {
  const b = req.body as Record<string, string | undefined>;
  const productId = b.productId?.trim() || null;
  if (productId && !UUID.test(productId))
    throw new ValidationError("Invalid productId");
  const result = await intake({
    policy: parsePolicy(b.policy),
    text: String(b.text ?? "").slice(0, 100_000),
    files: (req.files as Express.Multer.File[] | undefined) ?? [],
    productId,
    deviceClass: b.deviceClass?.trim().slice(0, 30) || null,
  });
  res.status(201).json(result);
});

/** Runs the validation and stores it as a Draft (saved by name afterwards). */
export const postValidation = wrap(async (req, res) => {
  const productId = id(req, "productId");
  res
    .status(201)
    .json(
      await runValidation(
        productId,
        req.body?.characteristics ?? null,
        parsePolicy(req.body?.policy),
        req.body?.deviceClass ?? null,
        req.body?.intake ?? null,
        req.body?.documentIds ?? null,
      ),
    );
});

export const getProductValidations = wrap(async (req, res) => {
  res.json(await listValidations({ productId: id(req, "productId") }));
});

export const getAllValidations = wrap(async (req, res) => {
  res.json(await listValidations({ savedOnly: req.query.saved === "true" }));
});

export const getOneValidation = wrap(async (req, res) => {
  res.json(await getValidation(id(req, "validationId")));
});

export const postSaveValidation = wrap(async (req, res) => {
  const { savedBy, notes } = req.body as {
    savedBy: string;
    notes?: string | null;
  };
  res.json(
    await saveValidation(id(req, "validationId"), savedBy, notes ?? null),
  );
});

export const deleteValidation = wrap(async (req, res) => {
  await deleteDraftValidation(id(req, "validationId"));
  res.status(204).end();
});
