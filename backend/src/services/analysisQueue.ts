import {
  analyseChange,
  POST_ANALYSIS_STATUS,
} from "../pipeline/changeAnalysisPipeline.js";
import {
  ANALYSING,
  listChangeIdsWithStatus,
  markAnalysisFailed,
} from "../repository/changeRepository.js";
import { hasReportForChange } from "../repository/reportRepository.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import { logger } from "../utils/logger.js";
import { analysisProgress } from "./analysisEvents.js";

const MAX_CONCURRENT = Math.max(
  1,
  Number(process.env.ANALYSIS_CONCURRENCY ?? 2) || 2,
);

interface Job {
  changeId: string;
  title?: string;
  previousStatus?: string;
}

const waiting: Job[] = [];
const running = new Set<string>();

export function isAnalysisQueued(changeId: string): boolean {
  return running.has(changeId) || waiting.some((j) => j.changeId === changeId);
}

export function enqueueAnalysis(job: Job): boolean {
  if (isAnalysisQueued(job.changeId)) return false;
  waiting.push(job);
  pump();
  return true;
}

function pump(): void {
  while (running.size < MAX_CONCURRENT && waiting.length) {
    const job = waiting.shift()!;
    running.add(job.changeId);
    void run(job).finally(() => {
      running.delete(job.changeId);
      pump();
    });
  }
}

async function run(job: Job): Promise<void> {
  const started = Date.now();
  const progress = analysisProgress(job.changeId); // live steps + streamed draft for the browser
  try {
    // A re-analysis of a change already in review keeps its workflow status.
    await analyseChange(job.changeId, {
      title: job.title,
      statusAfter: job.previousStatus ?? POST_ANALYSIS_STATUS,
      progress,
    });
    progress.finish({ ok: true });
    logger.info(
      `Analysis complete for change ${job.changeId} in ${Math.round((Date.now() - started) / 1000)}s`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Analysis failed for change ${job.changeId}`, {
      error: message,
    });
    try {
      const hadReport = await hasReportForChange(job.changeId);
      await markAnalysisFailed(
        job.changeId,
        message,
        hadReport ? (job.previousStatus ?? POST_ANALYSIS_STATUS) : undefined,
      );
      await logAuditEvent({
        changeId: job.changeId,
        source: "analysis-failed",
        detail: {
          error: message,
          durationMs: Date.now() - started,
          keptPreviousReport: hadReport,
        },
      });
    } catch (dbErr) {
      logger.error(
        `Could not record the failed analysis for change ${job.changeId}`,
        dbErr,
      );
    }
    progress.finish({ ok: false, error: message });
  }
}

export async function resumePendingAnalyses(): Promise<number> {
  const ids = await listChangeIdsWithStatus(ANALYSING);
  for (const changeId of ids) enqueueAnalysis({ changeId });
  if (ids.length) logger.info(`Resumed ${ids.length} pending analysis job(s)`);
  return ids.length;
}
