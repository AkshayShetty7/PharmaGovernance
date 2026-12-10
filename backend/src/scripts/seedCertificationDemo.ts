/**
 * Demo data for Certification Tracking (no AI calls, database only):
 *  - extra certificates in other geographies (UK, CA, CH, BR, AU, JP, CN) for the demo products
 *  - a few earlier certificates as certification history
 *  - near-term expiry for two EU MDR CE certificates (so EU renewal reassessment can be shown)
 *  - demo renewal pathways on the seeded EU CE / ISO 13485 certificates
 * Everything is fictional. Run after seed:kb and migration 017:
 *   npx tsx src/scripts/seedCertificationDemo.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertRuntimeConfig } from "../config.js";
import { pool, query } from "../db.js";
import {
  insertCertificate,
  type RenewalPathway,
} from "../repository/productDossierRepository.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, "..", "data", "seeds", "certification_tracking_demo.json");
const SEED = "cert-demo";
const DEMO_NOTE = "Demo data — fictional certificate.";

interface DemoCert {
  model: string;
  countryCode: string;
  certType: string;
  authority: string;
  certNumber: string;
  expiresInDays: number;
  validityYears: number;
  renewalPathway?: RenewalPathway;
  status?: string;
  notes?: string;
}
interface DemoFile {
  pathwayDefaults: { certTypePattern: string; pathway: RenewalPathway }[];
  adjust: { model: string; certType: string; expiresInDays: number; validityYears: number }[];
  certificates: DemoCert[];
  history: DemoCert[];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
function dates(expiresInDays: number, validityYears: number) {
  const exp = new Date();
  exp.setUTCDate(exp.getUTCDate() + expiresInDays);
  const issued = new Date(exp);
  issued.setUTCFullYear(issued.getUTCFullYear() - validityYears);
  issued.setUTCDate(issued.getUTCDate() + 1);
  return { issuedOn: iso(issued), expiresOn: iso(exp) };
}

async function productIdByModel(model: string): Promise<string | null> {
  const res = await query<{ id: string }>(
    "SELECT id FROM products WHERE model = $1 ORDER BY (name LIKE '%(Demo)') DESC, created_at LIMIT 1",
    [model],
  );
  return res.rows[0]?.id ?? null;
}

async function main() {
  assertRuntimeConfig();
  const data = JSON.parse(await readFile(DATA_FILE, "utf8")) as DemoFile;

  await query("DELETE FROM product_certificates WHERE source = $1", [SEED]);

  let inserted = 0;
  for (const c of [...data.history, ...data.certificates]) {
    const productId = await productIdByModel(c.model);
    if (!productId) {
      console.warn(`  ! ${c.model}: product not found (run seed:kb first) — skipped`);
      continue;
    }
    await insertCertificate(productId, {
      certType: c.certType,
      countryCode: c.countryCode,
      renewalPathway: c.renewalPathway ?? null,
      authority: c.authority,
      certNumber: c.certNumber,
      ...dates(c.expiresInDays, c.validityYears),
      status: c.status ?? "Active",
      notes: c.notes ? `${c.notes} ${DEMO_NOTE}` : DEMO_NOTE,
      source: SEED,
    });
    inserted++;
  }

  for (const a of data.adjust) {
    const productId = await productIdByModel(a.model);
    if (!productId) continue;
    const d = dates(a.expiresInDays, a.validityYears);
    await query(
      `UPDATE product_certificates SET issued_on = $3, expires_on = $4
        WHERE product_id = $1 AND cert_type = $2 AND source = 'seed'`,
      [productId, a.certType, d.issuedOn, d.expiresOn],
    );
  }

  for (const p of data.pathwayDefaults) {
    await query(
      `UPDATE product_certificates SET renewal_pathway = $2
        WHERE renewal_pathway IS NULL AND cert_type ~* $1 AND source IN ('seed', 'compliance-demo')`,
      [p.certTypePattern, p.pathway],
    );
  }

  // Seeded rows created before migration 017 may still lack a geography.
  await query(`UPDATE product_certificates SET country_code = 'US' WHERE country_code IS NULL AND cert_type ~* '^FDA '`);
  await query(`UPDATE product_certificates SET country_code = 'EU' WHERE country_code IS NULL AND cert_type ~* '^EU (MDR|IVDR|MDD)'`);
  await query(`UPDATE product_certificates SET country_code = 'GLOBAL' WHERE country_code IS NULL AND cert_type ~* 'ISO 13485'`);

  console.log(`Done: ${inserted} demo certificates, ${data.adjust.length} expiry adjustments, pathway defaults applied.`);
}

main()
  .catch((err) => {
    console.error("Seeding failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
