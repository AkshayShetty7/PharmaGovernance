import { createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { extractDocumentText } from "../utils/documentText.js";
import { ValidationError } from "../utils/errors.js";
import { parseMarkets } from "../utils/markets.js";
import { resolveProductFromText } from "../services/productResolver.js";
import { listAttachmentsForChange } from "../repository/changeAttachmentRepository.js";
import {
  getAnalysisStatus,
  getChangeRequestDetail,
  getChangeRequestList,
  reanalyseChange,
  submitChangeRequest,
} from "../services/changeAnalysisService.js";
import {
  ANALYSING,
  ANALYSIS_FAILED,
  archiveChange,
  updateChangeStatus,
  getChangeByDisplayId,
} from "../repository/changeRepository.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import {
  subscribeToAnalysis,
  type AnalysisEvent,
} from "../services/analysisEvents.js";
import { isAnalysisQueued } from "../services/analysisQueue.js";
import {
  generateSubmissionDraft,
  listSubmissions,
  parseMarketParam,
  recordSubmission,
  saveSubmissionDraft,
} from "../services/submissionService.js";
import { listAuditEventsForChange } from "../repository/auditLogRepository.js";

export async function getChangeRequests(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await getChangeRequestList());
  } catch (err) {
    next(err);
  }
}

export async function getChangeRequest(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await getChangeRequestDetail(req.params.id));
  } catch (err) {
    next(err);
  }
}

export async function postChangeRequest(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const { changeType, title, changeDescription, owner } = req.body;
    let productId: string = req.body.productId || "";
    const targetMarkets = parseMarkets(req.body.targetMarkets);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];

    const documents = [];
    for (const file of files) {
      const extracted = await extractDocumentText(file);
      documents.push({
        ...extracted,
        fileHash: createHash("sha256").update(file.buffer).digest("hex"),
      });
    }

    const description = String(changeDescription ?? "").trim();
    if (description.length < 10 && documents.length === 0) {
      throw new ValidationError(
        "Describe the change in at least 10 characters, or attach a document describing it.",
      );
    }

    let productDetection: Record<string, unknown> | undefined;
    if (!productId) {
      const text = [
        title,
        description,
        ...documents.map((d) => d.text.slice(0, 4000)),
      ]
        .filter(Boolean)
        .join("\n");
      const r = await resolveProductFromText(text);
      if (!r.product) {
        const names = r.candidates.map(
          (c) => `${c.name}${c.model ? ` (${c.model})` : ""}`,
        );
        throw new ValidationError(
          names.length
            ? `Couldn't tell which product this change is about — possible matches: ${names.join(", ")}. Please select the product.`
            : "Couldn't tell which product this change is about. Mention its name or model number, or select the product.",
        );
      }
      productId = r.product.id;
      productDetection = {
        matchedBy: r.matchedBy,
        product: r.product.name,
        evidence: r.product.evidence,
      };
    }

    const result = await submitChangeRequest({
      productId,
      changeType: changeType || undefined,
      title,
      changeDescription: description,
      owner,
      documents,
      targetMarkets,
      productDetection,
    });

    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
}

const REVIEW_STATUS = {
  review: "Regulatory Review",
  approval: "Pending Approval",
} as const;

export async function postReviewRequest(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const change = await getChangeByDisplayId(String(req.params.id));
    const action = req.body.action as keyof typeof REVIEW_STATUS;
    if (["Approved", "Rejected"].includes(change.status)) {
      throw new ValidationError(
        `This change is already ${change.status.toLowerCase()}.`,
      );
    }
    if (change.status === ANALYSING || change.status === ANALYSIS_FAILED) {
      throw new ValidationError(
        "Wait for a completed AI assessment before sending this change for review.",
      );
    }
    const status = REVIEW_STATUS[action];
    await updateChangeStatus(change.id, status);
    await logAuditEvent({
      changeId: change.id,
      source: action === "review" ? "sent-for-review" : "sent-for-approval",
      detail: {
        previousStatus: change.status,
        newStatus: status,
        assignee: req.body.assignee || null,
        note: req.body.note || null,
        requestedAt: new Date().toISOString(),
      },
    });
    res.json({ id: change.display_id ?? change.id, status });
  } catch (err) {
    next(err);
  }
}

export async function deleteChangeRequest(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const change = await getChangeByDisplayId(String(req.params.id));
    await archiveChange(change.id);
    await logAuditEvent({
      changeId: change.id,
      source: "archived",
      detail: {
        status: change.status,
        archivedAt: new Date().toISOString(),
        reason: req.body?.reason ?? null,
      },
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function postDetectProduct(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await resolveProductFromText(String(req.body.text)));
  } catch (err) {
    next(err);
  }
}

export async function getChangeRequestAttachments(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const change = await getChangeByDisplayId(req.params.id);
    res.json(await listAttachmentsForChange(change.id));
  } catch (err) {
    next(err);
  }
}

export async function getChangeRequestAuditLog(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const change = await getChangeByDisplayId(req.params.id);
    res.json(await listAuditEventsForChange(change.id));
  } catch (err) {
    next(err);
  }
}

export async function getChangeRequestStatus(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await getAnalysisStatus(req.params.id));
  } catch (err) {
    next(err);
  }
}

export async function postReanalyse(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res
      .status(202)
      .json(await reanalyseChange(req.params.id, req.body?.reason));
  } catch (err) {
    next(err);
  }
}

export async function getChangeRequestEvents(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  let change;
  try {
    change = await getChangeByDisplayId(String(req.params.id));
  } catch (err) {
    next(err);
    return;
  }

  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const running = change.status === ANALYSING || isAnalysisQueued(change.id);
  if (!running) {
    send("idle", { status: change.status });
    res.end();
    return;
  }

  let closed = false;
  let heartbeat: NodeJS.Timeout | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  };
  const { snapshot, unsubscribe } = subscribeToAnalysis(
    change.id,
    (e: AnalysisEvent) => {
      if (closed) return;
      send(e.type, e);
      if (e.type === "done" || e.type === "failed") close();
    },
    { waitForStart: true },
  );
  send("snapshot", snapshot ?? { steps: [], draft: "", finished: null });
  if (snapshot?.finished) {
    close();
    return;
  }

  // Comment line every 15 s keeps proxies / load balancers from closing an idle stream.
  heartbeat = setInterval(() => res.write(": keep-alive\n\n"), 15_000);
  req.on("close", close);
}

// ---- Regulator documents (510(k) / PMA supplement draft, notified-body notification) ----

export async function getSubmissions(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json(await listSubmissions(String(req.params.id)));
  } catch (err) {
    next(err);
  }
}

/** AI drafts the document (takes ~30–60 s); saved as a new version. */
export async function postGenerateSubmission(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res
      .status(201)
      .json(
        await generateSubmissionDraft(
          String(req.params.id),
          parseMarketParam(String(req.params.market)),
        ),
      );
  } catch (err) {
    next(err);
  }
}

/** Save a written / edited draft (JSON), or an uploaded file (multipart "file" — its text is extracted). */
export async function postSubmissionDraft(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const market = parseMarketParam(String(req.params.market));
    const [file] = (req.files as Express.Multer.File[] | undefined) ?? [];
    const input = file
      ? await extractDocumentText(file, { maxChars: 200_000 }).then((d) => ({
          content: d.text,
          origin: "uploaded" as const,
          fileName: d.fileName,
        }))
      : {
          content: String(req.body.content ?? ""),
          origin:
            req.body.origin === "written"
              ? ("written" as const)
              : ("edited" as const),
        };
    res
      .status(201)
      .json(await saveSubmissionDraft(String(req.params.id), market, input));
  } catch (err) {
    next(err);
  }
}

export async function postRecordSubmission(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res
      .status(201)
      .json(
        await recordSubmission(
          String(req.params.id),
          parseMarketParam(String(req.params.market)),
          req.body,
        ),
      );
  } catch (err) {
    next(err);
  }
}
