import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import {
  getProductById,
  updateProduct,
} from "../repository/productRepository.js";
import {
  deleteCertificate,
  deleteDocument,
  insertCertificate,
  insertDocumentWithChunks,
  listBom,
  listCertificates,
  listDocuments,
  replaceBom,
  updateCertificate,
  updateDocumentReview,
} from "../repository/productDossierRepository.js";
import { isMissingColumn, MIGRATION_018_HINT } from "../utils/migrationCheck.js";
import { parseBomFile } from "../utils/bomParser.js";
import {
  extractDocumentText,
  MAX_DOSSIER_TEXT_CHARS,
} from "../utils/documentText.js";
import { embedDocumentText } from "../ml/productDocuments.js";
import { AppError, ValidationError } from "../utils/errors.js";

const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
const filesOf = (req: Request) =>
  (req.files as Express.Multer.File[] | undefined) ?? [];
const param = (req: Request, name: string) => String(req.params[name]);

/** Everything on file for a product: identifiers, BOM, certificates, documents. */
export async function getDossier(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const id = param(req, "id");
    const [product, bom, certificates, documents] = await Promise.all([
      getProductById(id),
      listBom(id),
      listCertificates(id),
      listDocuments(id),
    ]);
    res.json({ product, bom, certificates, documents });
  } catch (err) {
    next(err);
  }
}

export async function patchProduct(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await updateProduct(param(req, "id"), req.body));
  } catch (err) {
    next(err);
  }
}

export async function postBom(req: Request, res: Response, next: NextFunction) {
  try {
    const id = param(req, "id");
    await getProductById(id); // 404 early if the product doesn't exist
    const [file] = filesOf(req);
    if (!file)
      throw new ValidationError(
        'Attach the BOM spreadsheet under the "file" field.',
      );
    const items = await parseBomFile(file);
    const count = await replaceBom(id, items, {
      sourceFile: file.originalname,
      sourceHash: sha256(file.buffer),
    });
    res.status(201).json({ imported: count, bom: await listBom(id) });
  } catch (err) {
    next(err);
  }
}

export async function postCertificate(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const id = param(req, "id");
    await getProductById(id);
    const [file] = filesOf(req);
    const extracted = file ? await extractDocumentText(file) : null;
    const cert = await insertCertificate(id, {
      ...req.body,
      fileName: extracted?.fileName ?? null,
      fileHash: file ? sha256(file.buffer) : null,
      extractedText: extracted?.text ?? null,
    });
    res.status(201).json(cert);
  } catch (err) {
    next(err);
  }
}

export async function patchCertificate(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(
      await updateCertificate(param(req, "id"), param(req, "certId"), req.body),
    );
  } catch (err) {
    next(err);
  }
}

/** Records a document review (date, cycle, note). */
export async function patchDocumentReview(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(
      await updateDocumentReview(param(req, "id"), param(req, "docId"), req.body).catch((err) => {
        if (isMissingColumn(err)) throw new AppError(MIGRATION_018_HINT, 503);
        throw err;
      }),
    );
  } catch (err) {
    next(err);
  }
}

export async function removeCertificate(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    await deleteCertificate(param(req, "id"), param(req, "certId"));
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function postDocuments(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const id = param(req, "id");
    await getProductById(id);
    const files = filesOf(req);
    if (!files.length)
      throw new ValidationError(
        'Attach at least one document under the "files" field.',
      );
    const docType = String(req.body.docType || "Technical documentation").slice(
      0,
      100,
    );

    const extracted = [];
    for (const f of files)
      extracted.push({
        file: f,
        doc: await extractDocumentText(f, { maxChars: MAX_DOSSIER_TEXT_CHARS }),
      });

    const saved = [];
    for (const { file, doc } of extracted) {
      const chunks = await embedDocumentText(doc.text);
      saved.push(
        await insertDocumentWithChunks(
          id,
          {
            docType,
            fileName: doc.fileName,
            fileKind: doc.kind,
            sizeBytes: doc.sizeBytes,
            fileHash: sha256(file.buffer),
            textTruncated: doc.truncated,
          },
          chunks,
        ),
      );
    }
    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
}

export async function removeDocument(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    await deleteDocument(param(req, "id"), param(req, "docId"));
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
