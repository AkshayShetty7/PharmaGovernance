/**
 * Manual trigger for guidance ingestion. In normal operation this happens
 * automatically on server start (see src/server.ts) — it only does embedding
 * work for PDFs that are new or changed since the last run, and removes
 * chunks for PDFs that were deleted from docs/guidance/. Use this script to
 * run that same sync on demand (e.g. right after adding a batch of PDFs,
 * without restarting the server), or to force re-ingest a single file.
 *
 * Usage:
 *   npm run ingest-guidance                                  (sync everything under docs/guidance/)
 *   npm run ingest-guidance -- --file docs/guidance/fda/x.pdf (force re-ingest one file, ignoring its hash)
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pdfToText } from "../src/utils/pdfText.js";
import { pool } from "../src/db.js";
import { ingestGuidanceDocument } from "../src/ml/embeddings.js";
import { syncGuidanceFolder } from "../src/ml/guidanceSync.js";
import { upsertTrackedDocument } from "../src/repository/guidanceDocumentRepository.js";
import { logger } from "../src/utils/logger.js";
import { createHash } from "node:crypto";

const JURISDICTION_BY_FOLDER: Record<string, string> = { fda: "FDA", eu: "EU MDR" };

async function forceIngestOne(filePathArg: string) {
  const absolute = path.isAbsolute(filePathArg) ? filePathArg : path.join(process.cwd(), filePathArg);
  const folder = path.basename(path.dirname(absolute));
  const jurisdiction = JURISDICTION_BY_FOLDER[folder] ?? folder;
  const sourceDoc = path.basename(absolute, ".pdf");

  const buffer = await readFile(absolute);
  const hash = createHash("sha256").update(buffer).digest("hex");
  const fullText = await pdfToText(buffer);

  logger.info(`Force-ingesting ${sourceDoc} (${jurisdiction})`);
  const chunkCount = await ingestGuidanceDocument({
    sourceDoc,
    jurisdiction,
    version: hash.slice(0, 8),
    fullText,
  });
  await upsertTrackedDocument({ sourceDoc, jurisdiction, fileHash: hash, chunkCount });
  logger.info(`  -> stored ${chunkCount} chunks`);
}

async function run() {
  const fileArgIndex = process.argv.indexOf("--file");
  const onlyFile = fileArgIndex >= 0 ? process.argv[fileArgIndex + 1] : undefined;

  if (onlyFile) {
    await forceIngestOne(onlyFile);
    return;
  }

  const result = await syncGuidanceFolder();
  logger.info("Sync summary", result);
}

run()
  .catch((err) => {
    logger.error("Guidance ingestion failed", err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
