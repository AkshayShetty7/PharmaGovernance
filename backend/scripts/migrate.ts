import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/db.js";
import { logger } from "../src/utils/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, "..", "src", "data", "migrations");

async function run() {
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();

  if (files.length === 0) {
    logger.warn("No migration files found in src/data/migrations");
    return;
  }

  for (const file of files) {
    const sql = await readFile(path.join(migrationsDir, file), "utf8");
    logger.info(`Applying migration: ${file}`);
    await pool.query(sql);
  }

  logger.info("Migrations complete");
}

run()
  .catch((err) => {
    logger.error("Migration failed", err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
