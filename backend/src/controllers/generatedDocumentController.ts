import type { Request, Response, NextFunction } from "express";
import {
  getGeneratedDocument,
  listGeneratedDocuments,
  productDocumentOverview,
  queueBulkGeneration,
  queueGeneration,
  saveGeneratedDocument,
} from "../services/documentGenerationService.js";
import {
  editTextBlock,
  productBlocksForDisplay,
  resetTextBlock,
  TEXT_BLOCKS,
  type TextBlockKey,
} from "../docs/contentBlocks.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import { ValidationError } from "../utils/errors.js";
import { getProductSkus } from "../services/skuService.js";

const handle =
  (fn: (req: Request) => Promise<unknown>, status = 200) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(status).json(await fn(req));
    } catch (err) {
      next(err);
    }
  };

// --- per change ---
export const getDocs = handle((req) => listGeneratedDocuments(req.params.id));
export const postGenerate = handle(
  (req) =>
    queueGeneration(req.params.id, req.body.types, {
      confirmNotApplicable: req.body.confirmNotApplicable === true,
    }),
  202,
);

// --- all products (sidebar "Documents" page) ---
export const getOverview = handle(() => productDocumentOverview());
export const postBulkGenerate = handle(
  (req) =>
    queueBulkGeneration(req.body.items, {
      confirmNotApplicable: req.body.confirmNotApplicable === true,
    }),
  202,
);
export const getDoc = handle((req) => {
  const v = req.query.version ? Number(req.query.version) : undefined;
  if (v !== undefined && (!Number.isInteger(v) || v < 1))
    throw new ValidationError("version must be a positive whole number");
  return getGeneratedDocument(req.params.id, req.params.type, v);
});
export const postDoc = handle((req) =>
  saveGeneratedDocument(req.params.id, req.params.type, req.body.content),
);

// --- per product: shared content blocks ---
function textKey(key: string): TextBlockKey {
  if (!(key in TEXT_BLOCKS))
    throw new ValidationError(
      `Only these blocks can be edited: ${Object.keys(TEXT_BLOCKS).join(", ")}`,
    );
  return key as TextBlockKey;
}

export const getBlocks = handle((req) =>
  productBlocksForDisplay(req.params.id, {
    extract: req.query.extract === "1",
  }),
);

export const putBlock = handle(async (req) => {
  const key = textKey(req.params.key);
  await editTextBlock(req.params.id, key, req.body.content);
  await logAuditEvent({
    source: "content-block-edited",
    detail: {
      productId: req.params.id,
      block: key,
      at: new Date().toISOString(),
    },
  });
  return productBlocksForDisplay(req.params.id);
});

export const deleteBlock = handle(async (req) => {
  const key = textKey(req.params.key);
  await resetTextBlock(req.params.id, key);
  await logAuditEvent({
    source: "content-block-reset",
    detail: {
      productId: req.params.id,
      block: key,
      at: new Date().toISOString(),
    },
  });
  return productBlocksForDisplay(req.params.id, { extract: true });
});

// --- per product: SKUs (point 4) ---
export const getProductSkuList = handle((req) => getProductSkus(req.params.id));
