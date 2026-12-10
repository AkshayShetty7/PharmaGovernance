import { AppError } from "./errors.js";

/** Postgres "undefined column" — the database is older than the code (migration not applied). */
export const isMissingColumn = (err: unknown) =>
  (err as { code?: string } | null)?.code === "42703";

export const MIGRATION_017_HINT =
  "Certification tracking needs database migration 017. Run: npx tsx src/scripts/runMigration.ts 017_certification_tracking.sql";

export const MIGRATION_018_HINT =
  "Recording document reviews needs database migration 018. Run: npx tsx src/scripts/runMigration.ts 018_document_review.sql";

/** Turns a missing-column error into a clear 503 that says which migration to run. */
export function rethrowIfMigrationMissing(err: unknown): never {
  if (isMissingColumn(err)) throw new AppError(MIGRATION_017_HINT, 503);
  throw err;
}
