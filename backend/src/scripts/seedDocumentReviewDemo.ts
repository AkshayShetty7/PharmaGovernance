/**
 * Demo data for Document Review (database only, no AI calls).
 *
 * Gives an ASSUMED last-review date to the periodic documents of the '(Compliance Demo)'
 * products whose text states no review date (risk management file, IFU, cybersecurity,
 * sterilization validation). These rows are marked review_basis = 'assumed' and shown as
 * "Demo – assumed" in the app. Reviews recorded in the app ('manual') are never overwritten.
 *
 * Everything else is read from the documents at run time (services/documentReviewService.ts):
 * review dates stated in the text, cycles stated in the text, and standards flags.
 *
 * Run after seed:compliance-demo and migration 018:
 *   npx tsx src/scripts/runMigration.ts 018
 *   npx tsx src/scripts/seedDocumentReviewDemo.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertRuntimeConfig } from "../config.js";
import { pool, query } from "../db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, "..", "data", "seeds", "document_review_demo.json");

interface DemoReview {
  model: string;
  docType: string;
  daysAgo?: number;
  date?: string;
  note: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
function reviewDate(r: DemoReview): string {
  if (r.date) return r.date;
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - (r.daysAgo ?? 0));
  return iso(d);
}

async function main() {
  assertRuntimeConfig();
  const data = JSON.parse(await readFile(DATA_FILE, "utf8")) as { reviews: DemoReview[] };

  // Start from a clean slate for demo rows only.
  await query(
    `UPDATE product_documents SET last_reviewed_on = NULL, review_basis = NULL, review_note = NULL
      WHERE review_basis = 'assumed'`,
  );

  let updated = 0;
  for (const r of data.reviews) {
    const res = await query(
      `UPDATE product_documents d
          SET last_reviewed_on = $3, review_basis = 'assumed', review_note = $4
         FROM products p
        WHERE p.id = d.product_id
          AND p.model = $1 AND p.name LIKE '%(Compliance Demo)'
          AND d.doc_type = $2
          AND d.review_basis IS DISTINCT FROM 'manual'`,
      [r.model, r.docType, reviewDate(r), `Demo – assumed review date. ${r.note}`],
    );
    if (!res.rowCount) console.warn(`  ! ${r.model} / ${r.docType}: no document (run seed:compliance-demo first) or a recorded review exists — skipped`);
    updated += res.rowCount ?? 0;
  }
  console.log(`Done: ${updated} documents given an assumed review date.`);
}

main()
  .catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(
      "Seeding failed:",
      /column .* does not exist/i.test(msg) ? `${msg} — run migration 018 first (npx tsx src/scripts/runMigration.ts 018)` : msg,
    );
    process.exitCode = 1;
  })
  .finally(() => pool.end());
