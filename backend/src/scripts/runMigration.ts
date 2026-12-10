/**
 * Applies one SQL migration from src/data/migrations using the app's own database
 * settings (.env: DATABASE_URL or PGHOST/PGUSER/...), so psql isn't needed.
 * The migrations are written to be safe to re-run (IF NOT EXISTS / ON CONFLICT).
 *
 *   npx tsx src/scripts/runMigration.ts 017_certification_tracking.sql
 */
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertRuntimeConfig } from "../config.js";
import { pool } from "../db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(__dirname, "..", "data", "migrations");

async function main() {
  assertRuntimeConfig();
  const arg = process.argv[2];
  if (!arg) {
    console.log("Usage: npx tsx src/scripts/runMigration.ts <file.sql | number, e.g. 017>");
    console.log("Available:", (await readdir(DIR)).filter((f) => f.endsWith(".sql")).join(", "));
    return;
  }
  const files = (await readdir(DIR)).filter((f) => f.endsWith(".sql"));
  const file = files.find((f) => f === arg || f.startsWith(`${arg}_`));
  if (!file) throw new Error(`Migration "${arg}" not found in ${DIR}`);
  const sql = await readFile(path.join(DIR, file), "utf8");
  console.log(`Applying ${file}…`);
  await pool.query(sql);
  console.log(`Done: ${file}`);
}

main()
  .catch((err) => {
    console.error("Migration failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
