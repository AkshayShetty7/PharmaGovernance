import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { MAX_FILE_BYTES, MAX_FILES } from "../utils/documentText.js";
import { ValidationError } from "../utils/errors.js";

function makeUpload(
  field: string,
  maxFiles: number,
  maxBytes = MAX_FILE_BYTES,
) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: maxFiles, fields: 30 },
  }).array(field, maxFiles);

  return function (req: Request, res: Response, next: NextFunction): void {
    upload(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        const messages: Record<string, string> = {
          LIMIT_FILE_SIZE: `Each file must be ${Math.round(maxBytes / (1024 * 1024))} MB or smaller.`,
          LIMIT_FILE_COUNT: `Attach at most ${maxFiles} file${maxFiles === 1 ? "" : "s"}.`,
          LIMIT_UNEXPECTED_FILE: `Upload files under the "${field}" field (max ${maxFiles}).`,
        };
        next(new ValidationError(messages[err.code] ?? err.message));
        return;
      }
      next(err);
    });
  };
}

export const uploadDocuments = makeUpload("files", MAX_FILES);

export const uploadSingleFile = makeUpload("file", 1);

/** Compliance Validation intake: up to 10 files per call (the page sends folders in batches). */
export const uploadIntakeFiles = makeUpload("files", 10, 25 * 1024 * 1024);

/** Knowledge Base: up to 20 files per call (the page sends folders in batches), 25 MB each. */
export const uploadKbFiles = makeUpload("files", 20, 25 * 1024 * 1024);

export const uploadDossierDocuments = makeUpload(
  "files",
  MAX_FILES,
  25 * 1024 * 1024,
);
