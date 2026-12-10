import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import {
  addQuestion,
  createFromLetter,
  createPrediction,
  deleteDraft,
  editItem,
  generateAnswers,
  getRegulatorQueryView,
  listRegulatorQueryViews,
  removeItem,
  saveRegulatorQuery,
  updateDetails,
} from "../services/regulatorQueryService.js";
import { ValidationError } from "../utils/errors.js";
import type { Market } from "../utils/markets.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const id = (req: Request, name: string) => {
  const v = String(req.params[name]);
  if (!UUID.test(v)) throw new ValidationError(`Invalid ${name}`);
  return v;
};
type Handler = (req: Request, res: Response) => Promise<void>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

function market(v: unknown): Market {
  const m = String(v ?? "US").trim().toUpperCase();
  if (m !== "US" && m !== "EU") throw new ValidationError("market must be US or EU");
  return m;
}

function optionalDate(v: unknown, field: string): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!DATE.test(s) || Number.isNaN(Date.parse(s))) throw new ValidationError(`${field} must be a date (YYYY-MM-DD)`);
  return s;
}

/** Busboy hands multipart file names over as latin1; recover UTF-8 names. */
function fileNameOf(raw: string): string {
  const base = path.basename(raw.replace(/\\/g, "/"));
  const utf8 = Buffer.from(base, "latin1").toString("utf8");
  return (/[^\u0000-ÿ]/.test(base) || utf8.includes("�") ? base : utf8).slice(0, 255);
}

/** Respond mode (multipart): the regulator's letter as a file and/or pasted text. */
export const postLetter = wrap(async (req, res) => {
  const b = req.body as Record<string, string | undefined>;
  const productId = String(b.productId ?? "").trim();
  if (!UUID.test(productId)) throw new ValidationError("Select a device.");
  const file = ((req.files as Express.Multer.File[] | undefined) ?? [])[0];
  const result = await createFromLetter({
    productId,
    market: market(b.market),
    text: String(b.text ?? "").slice(0, 100_000),
    file: file ? { originalname: fileNameOf(file.originalname), size: file.size, buffer: file.buffer } : null,
    regulatorReference: String(b.regulatorReference ?? "").trim().slice(0, 120) || null,
    receivedOn: optionalDate(b.receivedOn, "receivedOn"),
    dueOn: optionalDate(b.dueOn, "dueOn"),
  });
  res.status(201).json(result);
});

/** Prepare mode: AI-predicted questions for a device. */
export const postPrediction = wrap(async (req, res) => {
  const { productId, market: m, count } = req.body as { productId: string; market: string; count?: number };
  res.status(201).json(await createPrediction({ productId, market: market(m), count }));
});

export const getList = wrap(async (req, res) => {
  const mode = req.query.mode === "respond" || req.query.mode === "prepare" ? req.query.mode : undefined;
  res.json(await listRegulatorQueryViews(req.query.saved === "true", mode));
});

export const getOne = wrap(async (req, res) => {
  res.json(await getRegulatorQueryView(id(req, "queryId")));
});

export const patchDetails = wrap(async (req, res) => {
  const b = req.body as { title?: string; regulatorReference?: string | null; receivedOn?: string | null; dueOn?: string | null };
  res.json(
    await updateDetails(id(req, "queryId"), {
      title: b.title,
      regulatorReference: b.regulatorReference === undefined ? undefined : b.regulatorReference?.trim() || null,
      receivedOn: b.receivedOn === undefined ? undefined : optionalDate(b.receivedOn, "receivedOn"),
      dueOn: b.dueOn === undefined ? undefined : optionalDate(b.dueOn, "dueOn"),
    }),
  );
});

export const postAnswers = wrap(async (req, res) => {
  const { itemIds } = req.body as { itemIds?: string[] };
  res.json(await generateAnswers(id(req, "queryId"), itemIds));
});

export const postItem = wrap(async (req, res) => {
  const { question, topic } = req.body as { question: string; topic?: string | null };
  res.status(201).json(await addQuestion(id(req, "queryId"), question, topic));
});

export const patchItem = wrap(async (req, res) => {
  res.json(await editItem(id(req, "queryId"), id(req, "itemId"), req.body));
});

export const deleteItem = wrap(async (req, res) => {
  res.json(await removeItem(id(req, "queryId"), id(req, "itemId")));
});

export const postSave = wrap(async (req, res) => {
  const { savedBy, notes } = req.body as { savedBy: string; notes?: string | null };
  res.json(await saveRegulatorQuery(id(req, "queryId"), savedBy, notes ?? null));
});

export const deleteQuery = wrap(async (req, res) => {
  await deleteDraft(id(req, "queryId"));
  res.status(204).end();
});
