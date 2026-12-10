import { createHash } from "node:crypto";
import { chatComplete } from "../llm/openaiClient.js";
import { embedDocumentText } from "../ml/productDocuments.js";
import { query } from "../db.js";
import { createProduct, getProductById, updateProduct } from "../repository/productRepository.js";
import { insertDocumentWithChunks } from "../repository/productDossierRepository.js";
import { resolveProductFromText } from "./productResolver.js";
import { defaultCharacteristicsFor, normalizeCharacteristics } from "./complianceValidationService.js";
import {
  CHARACTERISTIC_LABELS,
  COMPLIANCE_DOC_TYPES,
  POLICIES,
  rulesFor,
  type DeviceCharacteristics,
  type Policy,
} from "../compliance/rules.js";
import { extractDocumentText, MAX_DOSSIER_TEXT_CHARS } from "../utils/documentText.js";
import { ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import type { Product } from "../types.js";

export interface IntakeFile {
  originalname: string;
  size: number;
  buffer: Buffer;
}

export interface IntakeResult {
  product: { id: string; name: string; model: string; riskClass: string };
  created: boolean;
  matchedBy: string | null;
  deviceClass: string | null;
  characteristics: DeviceCharacteristics;
  documents: { documentId: string; fileName: string; docType: string; status: "added" | "already on file"; typedBy: "ai" | "file-name" | "default" }[];
  aiError: string | null;
}

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const DOC_TYPES = COMPLIANCE_DOC_TYPES as readonly string[];
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** File-name keyword guess (longest keyword match wins), used when the AI gives no valid type. */
export function guessDocType(fileName: string, policy: Policy): string | null {
  const name = fileName.replace(/\.[^.]+$/, "").replace(/[_\-.]+/g, " ");
  let best: { len: number; type: string } | null = null;
  for (const r of rulesFor(policy)) {
    if (!r.docTypes.length) continue;
    const m = name.match(new RegExp(r.fileKeywords.source, "i"));
    if (m && (!best || m[0].length > best.len)) best = { len: m[0].length, type: r.docTypes[0] };
  }
  return best?.type ?? null;
}

interface Extracted {
  productName?: string;
  model?: string;
  version?: string;
  deviceClass?: string;
  fdaProductCode?: string;
  specification?: string;
  characteristics?: Record<string, unknown>;
  typedTextDocType?: string;
  documents?: { fileName?: string; docType?: string }[];
}

async function aiExtract(policy: Policy, typed: string, files: { fileName: string; text: string }[], wantProduct: boolean): Promise<Extracted> {
  const classes = POLICIES.find((p) => p.value === policy)!.classes;
  const system = [
    "You read medical device documentation and return JSON only.",
    wantProduct
      ? `Identify the product: productName (commercial name), model, version, deviceClass (one of: ${classes.join(", ")}, or "" if not stated), fdaProductCode (3 letters, or ""), specification (one short paragraph of key technical specs, or "").`
      : "Product details are already known; return them as empty strings.",
    `characteristics: an object with booleans for these keys, true only when the input says so: ${Object.entries(CHARACTERISTIC_LABELS).map(([k, l]) => `${k} (${l})`).join("; ")}.`,
    `documents: for each file, {fileName, docType} where docType is EXACTLY one of: ${DOC_TYPES.join(" | ")}.`,
    `typedTextDocType: the docType that best fits the typed text (same list), or "Device description" if it only describes the product.`,
    "Never invent values that are not in the input.",
    'Shape: {"productName":"","model":"","version":"","deviceClass":"","fdaProductCode":"","specification":"","characteristics":{},"typedTextDocType":"","documents":[{"fileName":"","docType":""}]}',
  ].join("\n");
  const user = [
    `POLICY: ${policy}`,
    typed ? `TYPED TEXT:\n${clip(typed, 6000)}` : "TYPED TEXT: (none)",
    "",
    "FILES:",
    ...files.map((f) => `--- ${f.fileName}\n${clip(f.text, 1500)}`),
  ].join("\n");
  return JSON.parse(await chatComplete(system, user, { jsonMode: true, temperature: 0 })) as Extracted;
}

export async function intake(input: {
  policy: Policy;
  text: string;
  files: IntakeFile[];
  productId?: string | null;
  deviceClass?: string | null;
}): Promise<IntakeResult> {
  const typed = input.text.trim();
  if (!typed && !input.files.length) throw new ValidationError("Write the product / document details or attach at least one file.");

  // 1) Read the files
  const read: { file: IntakeFile; fileName: string; kind: string; text: string; truncated: boolean }[] = [];
  for (const f of input.files) {
    const doc = await extractDocumentText(f, { maxChars: MAX_DOSSIER_TEXT_CHARS });
    read.push({ file: f, fileName: doc.fileName, kind: doc.kind, text: doc.text, truncated: doc.truncated });
  }

  // 2) AI reads product details, profile and document types (fallbacks below if it fails)
  let ai: Extracted = {};
  let aiError: string | null = null;
  try {
    ai = await aiExtract(input.policy, typed, read.map((r) => ({ fileName: r.fileName, text: r.text })), !input.productId);
  } catch (err) {
    aiError = err instanceof Error ? err.message : String(err);
    logger.warn("Compliance intake: AI extraction failed", { error: aiError });
  }

  // 3) Product: given → existing match → new
  let product: Product;
  let created = false;
  let matchedBy: string | null = null;
  if (input.productId) {
    product = await getProductById(input.productId);
    matchedBy = "previous batch";
  } else {
    const probe = [ai.productName, ai.model, typed, ...read.map((r) => `${r.fileName}\n${r.text.slice(0, 2000)}`)].filter(Boolean).join("\n").slice(0, 12000);
    const found = await resolveProductFromText(probe).catch(() => null);
    if (found?.product) {
      product = await getProductById(found.product.id);
      matchedBy = found.matchedBy;
    } else {
      const name = (ai.productName ?? "").trim();
      if (!name) {
        throw new ValidationError(
          aiError
            ? `Couldn't read the product name (${aiError}). Mention the product name and model in the text.`
            : "Couldn't find the product name. Mention the product name and model in the text.",
        );
      }
      const code = (ai.fdaProductCode ?? "").trim().toUpperCase();
      product = await createProduct({
        name: name.slice(0, 200),
        model: (ai.model ?? "").slice(0, 200),
        version: (ai.version ?? "").slice(0, 100),
        productLine: "",
        riskClass: (input.deviceClass || ai.deviceClass || "").slice(0, 50),
        markets: input.policy === "EU-MDR" ? "EU" : "US",
        currentSpec: ai.specification?.slice(0, 20000) || null,
        currentClassification: null,
        fdaProductCode: /^[A-Z]{3}$/.test(code) ? code : null,
        fdaSubmissionNumbers: null,
        udiDi: null,
      });
      created = true;
    }
  }

  // Fill empty product fields from the input (never overwrite what's there).
  if (!created && !input.productId) {
    const patch: Partial<Product> = {};
    const code = (ai.fdaProductCode ?? "").trim().toUpperCase();
    if (!product.model && ai.model) patch.model = ai.model.slice(0, 200);
    if (!product.riskClass && (input.deviceClass || ai.deviceClass)) patch.riskClass = (input.deviceClass || ai.deviceClass)!.slice(0, 50);
    if (!product.fdaProductCode && /^[A-Z]{3}$/.test(code)) patch.fdaProductCode = code;
    if (!product.currentSpec && ai.specification) patch.currentSpec = ai.specification.slice(0, 20000);
    if (Object.keys(patch).length) product = await updateProduct(product.id, patch);
  }

  // 4) Store documents (skip identical files already on file)
  const aiTypes = new Map((ai.documents ?? []).map((d) => [String(d.fileName ?? ""), String(d.docType ?? "")]));
  const documents: IntakeResult["documents"] = [];
  const store = async (fileName: string, kind: string, text: string, sizeBytes: number, hash: string, truncated: boolean, docType: string, typedBy: IntakeResult["documents"][number]["typedBy"]) => {
    const same = await query<{ id: string }>(
      "SELECT id FROM product_documents WHERE product_id = $1 AND file_hash = $2 LIMIT 1",
      [product.id, hash],
    );
    if (same.rows.length) {
      documents.push({ documentId: same.rows[0].id, fileName, docType, status: "already on file", typedBy });
      return;
    }
    const chunks = await embedDocumentText(text);
    const saved = await insertDocumentWithChunks(product.id, { docType, fileName, fileKind: kind, sizeBytes, fileHash: hash, textTruncated: truncated }, chunks);
    documents.push({ documentId: saved.id, fileName, docType, status: "added", typedBy });
  };

  for (const r of read) {
    const aiType = aiTypes.get(r.fileName);
    const guess = guessDocType(r.fileName, input.policy);
    const [docType, typedBy] = aiType && DOC_TYPES.includes(aiType) ? [aiType, "ai" as const] : guess ? [guess, "file-name" as const] : ["Other", "default" as const];
    await store(r.fileName, r.kind, r.text, r.file.size, sha256(r.file.buffer), r.truncated, docType, typedBy);
  }
  if (typed.length >= 20) {
    const t = ai.typedTextDocType && DOC_TYPES.includes(ai.typedTextDocType) ? ai.typedTextDocType : "Device description";
    const fileName = `Typed details — ${new Date().toISOString().slice(0, 16).replace("T", " ")}.txt`;
    await store(fileName, "text", typed, Buffer.byteLength(typed), sha256(typed), false, t, ai.typedTextDocType ? "ai" : "default");
  }

  // 5) Device profile: what the input says, on top of what was known for the product
  const known = await defaultCharacteristicsFor(product.id);
  const said = normalizeCharacteristics({ ...known, ...Object.fromEntries(Object.entries(ai.characteristics ?? {}).filter(([, v]) => v === true)) });

  return {
    product: { id: product.id, name: product.name, model: product.model, riskClass: product.riskClass },
    created,
    matchedBy,
    deviceClass: input.deviceClass || product.riskClass || null,
    characteristics: said,
    documents,
    aiError,
  };
}
