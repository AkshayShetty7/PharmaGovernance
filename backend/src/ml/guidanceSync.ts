import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pdfToText } from "../utils/pdfText.js";
import { ingestGuidanceDocument } from "./embeddings.js";
import { deleteChunksForSourceDoc } from "../repository/guidanceChunkRepository.js";
import {
  deleteTrackedDocument,
  listTrackedDocuments,
  upsertTrackedDocument,
} from "../repository/guidanceDocumentRepository.js";
import { logger } from "../utils/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const guidanceRoot = path.join(__dirname, "..", "..", "docs", "guidance");

const JURISDICTION_BY_FOLDER: Record<string, string> = {
  fda: "FDA",
  eu: "EU MDR",
};

interface DiskDoc {
  sourceDoc: string;
  jurisdiction: string;
  filePath: string;
}

async function scanDisk(): Promise<DiskDoc[]> {
  const docs: DiskDoc[] = [];

  try {
    const stray = (await readdir(guidanceRoot)).filter((f) =>
      f.toLowerCase().endsWith(".pdf"),
    );
    if (stray.length) {
      logger.warn(
        `Guidance sync: ${stray.length} PDF(s) in docs/guidance/ are ignored — move them into ` +
          `docs/guidance/fda/ or docs/guidance/eu/`,
        { files: stray },
      );
    }
  } catch {
    logger.warn(`Guidance sync: folder not found: ${guidanceRoot}`);
  }

  for (const [folder, jurisdiction] of Object.entries(JURISDICTION_BY_FOLDER)) {
    const dir = path.join(guidanceRoot, folder);
    let files: string[] = [];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.toLowerCase().endsWith(".pdf")) continue;
      docs.push({
        sourceDoc: path.basename(file, ".pdf"),
        jurisdiction,
        filePath: path.join(dir, file),
      });
    }
  }
  return docs;
}

const KEY_GUIDANCE: { jurisdiction: string; name: string; pattern: RegExp }[] =
  [
    {
      jurisdiction: "FDA",
      name: 'FDA "Deciding When to Submit a 510(k) for a Change to an Existing Device"',
      pattern: /510.?k.*change|deciding.*when.*submit/i,
    },
    {
      jurisdiction: "FDA",
      name: 'FDA "Deciding When to Submit a 510(k) for a Software Change to an Existing Device"',
      pattern: /software.*change/i,
    },
    {
      jurisdiction: "EU MDR",
      name: "MDCG 2020-3 (significant changes under Article 120)",
      pattern: /mdcg.?2020.?0?3\b/i,
    },
  ];

function warnMissingKeyGuidance(docs: DiskDoc[]): void {
  const missing = KEY_GUIDANCE.filter(
    (k) =>
      !docs.some(
        (d) => d.jurisdiction === k.jurisdiction && k.pattern.test(d.sourceDoc),
      ),
  );
  if (missing.length) {
    logger.warn(
      "Guidance sync: key change-assessment guidance not found in docs/guidance — verdicts will rely on regulation text only. " +
        "Add these PDFs (FDA ones to docs/guidance/fda/, MDCG to docs/guidance/eu/):",
      { missing: missing.map((m) => m.name) },
    );
  }
}

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export interface GuidanceSyncResult {
  added: string[];
  updated: string[];
  removed: string[];
  unchanged: string[];
  failed: string[];
}

export async function syncGuidanceFolder(): Promise<GuidanceSyncResult> {
  const [diskDocs, trackedDocs] = await Promise.all([
    scanDisk(),
    listTrackedDocuments(),
  ]);
  const trackedBySourceDoc = new Map(trackedDocs.map((d) => [d.source_doc, d]));
  const diskSourceDocs = new Set(diskDocs.map((d) => d.sourceDoc));
  warnMissingKeyGuidance(diskDocs);

  const result: GuidanceSyncResult = {
    added: [],
    updated: [],
    removed: [],
    unchanged: [],
    failed: [],
  };

  for (const doc of diskDocs) {
    const buffer = await readFile(doc.filePath);
    const hash = sha256(buffer);
    const tracked = trackedBySourceDoc.get(doc.sourceDoc);

    if (tracked && tracked.file_hash === hash) {
      result.unchanged.push(doc.sourceDoc);
      continue;
    }

    try {
      const fullText = await pdfToText(buffer);
      if (!fullText.trim())
        throw new Error("no extractable text (scanned PDF? run OCR first)");
      const chunkCount = await ingestGuidanceDocument({
        sourceDoc: doc.sourceDoc,
        jurisdiction: doc.jurisdiction,
        version: hash.slice(0, 8),
        fullText,
      });
      await upsertTrackedDocument({
        sourceDoc: doc.sourceDoc,
        jurisdiction: doc.jurisdiction,
        fileHash: hash,
        chunkCount,
      });
    } catch (err) {
      logger.error(`Guidance sync: failed to ingest ${doc.sourceDoc}`, {
        error: String(err),
      });
      result.failed.push(doc.sourceDoc);
      continue;
    }

    if (tracked) {
      result.updated.push(doc.sourceDoc);
    } else {
      result.added.push(doc.sourceDoc);
    }
  }

  for (const tracked of trackedDocs) {
    if (!diskSourceDocs.has(tracked.source_doc)) {
      await deleteChunksForSourceDoc(tracked.source_doc);
      await deleteTrackedDocument(tracked.source_doc);
      result.removed.push(tracked.source_doc);
    }
  }

  const total =
    result.added.length +
    result.updated.length +
    result.removed.length +
    result.failed.length;
  if (total === 0) {
    logger.info(
      `Guidance sync: no changes (${result.unchanged.length} document(s) unchanged)`,
    );
  } else {
    logger.info("Guidance sync complete", {
      added: result.added,
      updated: result.updated,
      removed: result.removed,
      failed: result.failed,
      unchanged: result.unchanged.length,
    });
  }

  return result;
}
