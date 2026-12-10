import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertRuntimeConfig } from "../config.js";
import { pool, query } from "../db.js";
import {
  createProduct,
  updateProduct,
} from "../repository/productRepository.js";
import {
  insertCertificate,
  insertDocumentWithChunks,
  replaceBom,
} from "../repository/productDossierRepository.js";
import { embedDocumentText } from "../ml/productDocuments.js";
import type { BomItem } from "../utils/bomParser.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(
  __dirname,
  "..",
  "data",
  "seeds",
  "knowledge_base_products.json",
);
const SEED = "seed";

interface SeedProduct {
  name: string;
  model: string;
  version: string;
  productLine: string;
  riskClass: string;
  markets: string;
  fdaProductCode: string;
  currentSpec: string;
  currentClassification: string;
  bom: Omit<BomItem, "lineNo" | "extra">[];
  certificates: {
    certType: string;
    certNumber: string;
    authority: string;
    issuedOn: string;
    expiresOn: string;
    status: string;
    notes: string;
  }[];
  technicalFile: string;
}

async function main() {
  assertRuntimeConfig();
  const { products } = JSON.parse(await readFile(DATA_FILE, "utf8")) as {
    products: SeedProduct[];
  };
  console.log(
    `Seeding ${products.length} products from ${path.basename(DATA_FILE)}…`,
  );

  for (const p of products) {
    const fields = {
      name: p.name,
      model: p.model,
      version: p.version,
      productLine: p.productLine,
      riskClass: p.riskClass,
      markets: p.markets,
      currentSpec: p.currentSpec,
      currentClassification: p.currentClassification,
      fdaProductCode: p.fdaProductCode,
    };
    const existing = await query<{ id: string }>(
      "SELECT id FROM products WHERE name = $1 LIMIT 1",
      [p.name],
    );
    const product = existing.rows[0]
      ? await updateProduct(existing.rows[0].id, fields)
      : await createProduct(fields);

    const bomFile = `${p.model}_BOM (seed)`;
    await replaceBom(
      product.id,
      p.bom.map((b, i) => ({ ...b, lineNo: i + 1, extra: {} })),
      { sourceFile: bomFile, sourceHash: sha256(JSON.stringify(p.bom)) },
    );

    await query(
      "DELETE FROM product_certificates WHERE product_id = $1 AND source = $2",
      [product.id, SEED],
    );
    for (const c of p.certificates) {
      await insertCertificate(product.id, { ...c, source: SEED });
    }

    const fileName = `${p.model}_Technical_File (seed).txt`;
    const fileHash = sha256(p.technicalFile);
    const existingDoc = await query<{ chunk_count: number }>(
      "SELECT chunk_count FROM product_documents WHERE product_id = $1 AND file_name = $2 AND file_hash = $3 LIMIT 1",
      [product.id, fileName, fileHash],
    );
    if (existingDoc.rows[0]?.chunk_count) {
      console.log(
        `  ✓ ${p.name} — ${p.bom.length} BOM lines, ${p.certificates.length} certificates, technical file unchanged (skipped)`,
      );
      continue;
    }

    const chunks = await embedDocumentText(p.technicalFile);
    await query(
      "DELETE FROM product_documents WHERE product_id = $1 AND file_name = $2",
      [product.id, fileName],
    );
    await insertDocumentWithChunks(
      product.id,
      {
        docType: "Technical file",
        fileName,
        fileKind: "text",
        sizeBytes: Buffer.byteLength(p.technicalFile),
        fileHash,
        textTruncated: false,
      },
      chunks,
    );

    console.log(
      `  ✓ ${p.name} — ${p.bom.length} BOM lines, ${p.certificates.length} certificates, ${chunks.length} embedded chunks`,
    );
  }
  console.log("Done.");
}

function sha256(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

main()
  .catch((err) => {
    console.error("Seeding failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
