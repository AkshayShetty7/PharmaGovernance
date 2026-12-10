import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEMO_PRODUCTS,
  certificatesFor,
  documentsFor,
} from "../compliance/demoProducts.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXPORT_DIR = path.join(
  __dirname,
  "..",
  "data",
  "seeds",
  "compliance-demo",
);
const SEED = "compliance-demo";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

async function exportFiles() {
  for (const p of DEMO_PRODUCTS) {
    const dir = path.join(EXPORT_DIR, p.model);
    await mkdir(dir, { recursive: true });
    const docs = documentsFor(p);
    for (const d of docs)
      await writeFile(path.join(dir, d.fileName), d.text, "utf8");
    const profile = Object.entries(p.characteristics)
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n");
    await writeFile(
      path.join(dir, "_README.txt"),
      [
        `${p.name} — model ${p.model}`,
        `FDA ${p.riskClass}, product code ${p.fdaProductCode}, 21 CFR ${p.regulation}`,
        "",
        "Upload each file with the document type below:",
        ...docs.map((d) => `  ${d.fileName}  →  ${d.docType}`),
        "",
        "Certificates to add:",
        ...certificatesFor(p).map(
          (c) =>
            `  ${c.certType}  ${c.certNumber}  issued ${c.issuedOn}${c.expiresOn ? `  expires ${c.expiresOn}` : ""}`,
        ),
        "",
        "Device profile:",
        profile,
      ].join("\n"),
      "utf8",
    );
    console.log(
      `  ✓ ${p.model}: ${docs.length} documents → ${path.relative(process.cwd(), dir)}`,
    );
  }
}

async function seedDatabase() {
  const { assertRuntimeConfig } = await import("../config.js");
  const { pool, query } = await import("../db.js");
  const { createProduct, updateProduct } =
    await import("../repository/productRepository.js");
  const { insertCertificate, insertDocumentWithChunks } =
    await import("../repository/productDossierRepository.js");
  const { embedDocumentText } = await import("../ml/productDocuments.js");
  const { setSetting } = await import("../repository/settingsRepository.js");
  const { profileKey } =
    await import("../services/complianceValidationService.js");

  assertRuntimeConfig();
  try {
    console.log(`Seeding ${DEMO_PRODUCTS.length} compliance demo products…`);
    for (const p of DEMO_PRODUCTS) {
      const fields = {
        name: p.name,
        model: p.model,
        version: p.version,
        productLine: p.productLine,
        riskClass: p.riskClass,
        markets: "US",
        fdaProductCode: p.fdaProductCode,
        currentClassification: `21 CFR ${p.regulation} — ${p.deviceType}, ${p.riskClass}`,
        currentSpec: p.specs.join("; "),
      };
      const existing = await query<{ id: string }>(
        "SELECT id FROM products WHERE name = $1 LIMIT 1",
        [p.name],
      );
      const product = existing.rows[0]
        ? await updateProduct(existing.rows[0].id, fields)
        : await createProduct(fields);

      await setSetting(profileKey(product.id), p.characteristics);

      await query(
        "DELETE FROM product_certificates WHERE product_id = $1 AND source = $2",
        [product.id, SEED],
      );
      for (const c of certificatesFor(p))
        await insertCertificate(product.id, { ...c, source: SEED });

      const docs = documentsFor(p);
      let embedded = 0;
      for (const d of docs) {
        const fileHash = sha256(d.text);
        const same = await query<{ chunk_count: number }>(
          "SELECT chunk_count FROM product_documents WHERE product_id = $1 AND file_name = $2 AND file_hash = $3 LIMIT 1",
          [product.id, d.fileName, fileHash],
        );
        if (same.rows[0]?.chunk_count) continue;
        const chunks = await embedDocumentText(d.text);
        await query(
          "DELETE FROM product_documents WHERE product_id = $1 AND file_name = $2",
          [product.id, d.fileName],
        );
        await insertDocumentWithChunks(
          product.id,
          {
            docType: d.docType,
            fileName: d.fileName,
            fileKind: "text",
            sizeBytes: Buffer.byteLength(d.text),
            fileHash,
            textTruncated: false,
          },
          chunks,
        );
        embedded++;
      }
      console.log(
        `  ✓ ${p.name} — ${docs.length} documents (${embedded} embedded), 2 certificates`,
      );
    }
    console.log(
      "Done. Open Compliance Validation and pick a product marked (Compliance Demo).",
    );
  } finally {
    await pool.end();
  }
}

const run = process.argv.includes("--export") ? exportFiles : seedDatabase;
run().catch((err) => {
  console.error("Failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
