import { createApp } from "./app.js";
import { config, assertRuntimeConfig } from "./config.js";
import { checkDbConnection } from "./db.js";
import { syncGuidanceFolder } from "./ml/guidanceSync.js";
import { resumePendingAnalyses } from "./services/analysisQueue.js";
import { logger } from "./utils/logger.js";
import { resetInterruptedIndexing } from "./repository/knowledgeBaseRepository.js";

async function main() {
  assertRuntimeConfig();

  try {
    await checkDbConnection();
    logger.info("Connected to PostgreSQL");
  } catch (err) {
    logger.error(
      "Could not connect to PostgreSQL. Check PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD in .env and that the database is running.",
      err
    );
    process.exit(1);
  }

  if (config.guidanceAutoSync) {
    try {
      await syncGuidanceFolder();
    } catch (err) {
      // Never block server startup on this — guidance search just won't have
      // fresh data until the sync issue (e.g. missing OPENAI_API_KEY) is fixed.
      logger.error(
        "Guidance sync failed on startup. The server will still start; fix the issue and re-run `npm run ingest-guidance` or restart.",
        err
      );
    }
  }

  // Re-queue analyses interrupted by a restart (changes still 'Analysing').
  try {
    await resumePendingAnalyses();
  } catch (err) {
    logger.error("Could not resume pending analyses (did you run migration 008?)", err);
  }

  // Knowledge Base: documents left 'indexing' by a restart go back to 'pending'.
  try {
    const reset = await resetInterruptedIndexing();
    if (reset) logger.info(`Knowledge Base: ${reset} interrupted document(s) reset to pending`);
  } catch (err) {
    logger.error("Could not check Knowledge Base indexing state (did you run migration 019?)", err);
  }

  const app = createApp();
  app.listen(config.port, () => {
    logger.info(`Backend listening on http://localhost:${config.port}`, { env: config.env });
  });
}

main().catch((err) => {
  logger.error("Fatal startup error", err);
  process.exit(1);
});
