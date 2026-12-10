import {
  ANALYSING,
  ANALYSIS_FAILED,
  getChangeByDisplayId,
  listChanges,
  markAnalysing,
} from "../repository/changeRepository.js";
import {
  getLatestReportForChange,
  hasReportForChange,
} from "../repository/reportRepository.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import {
  createChangeRecord,
  type ChangeDocument,
} from "../pipeline/changeAnalysisPipeline.js";
import { enqueueAnalysis, isAnalysisQueued } from "./analysisQueue.js";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../utils/errors.js";
import type { Market } from "../utils/markets.js";
import type { ChangeRequestDetail, ChangeRequestSummary } from "../types.js";

export async function getChangeRequestList(): Promise<ChangeRequestSummary[]> {
  return listChanges();
}

export interface AnalysisStatus {
  id: string;
  status: string;
  analysing: boolean;
  error: string | null;
  hasReport: boolean;
}

export async function getAnalysisStatus(
  displayId: string,
): Promise<AnalysisStatus> {
  const change = await getChangeByDisplayId(displayId);
  return {
    id: change.display_id ?? change.id,
    status: change.status,
    analysing: change.status === ANALYSING || isAnalysisQueued(change.id),
    error: change.analysis_error,
    hasReport: await hasReportForChange(change.id),
  };
}

export async function getChangeRequestDetail(
  displayId: string,
): Promise<ChangeRequestDetail> {
  const change = await getChangeByDisplayId(displayId);
  const id = change.display_id ?? change.id;
  try {
    const report = await getLatestReportForChange(change.id);
    return {
      ...report.output,
      status: change.status,
      analysisError: change.analysis_error,
    };
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
    if (change.status === ANALYSING) {
      throw new ConflictError(
        "The AI assessment for this change is still running.",
        { id, status: change.status, analysing: true },
      );
    }
    if (change.status === ANALYSIS_FAILED) {
      throw new ConflictError("The AI assessment for this change failed.", {
        id,
        status: change.status,
        analysing: false,
        analysisError: change.analysis_error,
      });
    }
    throw err;
  }
}

export async function submitChangeRequest(input: {
  productId: string;
  changeType?: string;
  title?: string;
  changeDescription: string;
  owner?: string;
  documents?: ChangeDocument[];
  targetMarkets?: Market[];
  productDetection?: Record<string, unknown>;
}): Promise<{
  changeId: string;
  status: string;
  detail: { id: string; title: string };
}> {
  const change = await createChangeRecord(input);
  enqueueAnalysis({ changeId: change.id, title: input.title });
  const id = change.display_id ?? change.id;
  return {
    changeId: change.id,
    status: ANALYSING,
    detail: { id, title: input.title ?? "" },
  };
}

export async function reanalyseChange(
  displayId: string,
  reason?: string,
): Promise<AnalysisStatus> {
  const change = await getChangeByDisplayId(displayId);
  if (["Approved", "Rejected"].includes(change.status)) {
    throw new ValidationError(
      `This change is already ${change.status.toLowerCase()} — it can't be re-analysed.`,
    );
  }
  if (!isAnalysisQueued(change.id)) {
    const previousStatus = [ANALYSING, ANALYSIS_FAILED].includes(change.status)
      ? undefined
      : change.status;
    await markAnalysing(change.id);
    await logAuditEvent({
      changeId: change.id,
      source: "reanalysis-requested",
      detail: {
        previousStatus: change.status,
        reason: reason ?? null,
        requestedAt: new Date().toISOString(),
      },
    });
    enqueueAnalysis({ changeId: change.id, previousStatus });
  }
  return getAnalysisStatus(displayId);
}
