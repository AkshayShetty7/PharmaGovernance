import { resolveProductFromText } from "./productResolver.js";
import { submitChangeRequest } from "./changeAnalysisService.js";
import { logAuditEvent } from "../repository/auditLogRepository.js";
import { getProductById } from "../repository/productRepository.js";
import { getSetting, setSetting } from "../repository/settingsRepository.js";
import {
  claimNotice,
  findNoticeId,
  getNotice,
  insertNotice,
  listNotices,
  markNoticeFailed,
  markNoticeLinked,
  setNoticeProduct,
  type PlmNoticeRow,
} from "../repository/plmRepository.js";
import {
  activePlmConnector,
  SOURCE_LABELS,
  type PlmNoticeInput,
} from "../plm/plmConnector.js";
import { ANALYSING, ANALYSIS_FAILED } from "../repository/changeRepository.js";
import { AppError, ConflictError, ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

const AUTO_ASSESS_KEY = "plm.autoAssess";
const MAX_DESCRIPTION = 19_000; // change descriptions are capped at 20,000 chars

export type NoticeStatus =
  | "New"
  | "Needs product"
  | "Starting"
  | "Assessing"
  | "Assessed"
  | "Assessment failed"
  | "Intake failed";

function statusOf(n: PlmNoticeRow): NoticeStatus {
  if (n.change_id) {
    if (n.change_status === ANALYSING) return "Assessing";
    if (n.change_status === ANALYSIS_FAILED) return "Assessment failed";
    return "Assessed";
  }
  if (n.intake_status === "Starting") return "Starting";
  if (n.intake_status === "Failed") return "Intake failed";
  return n.product_id ? "New" : "Needs product";
}

function toView(n: PlmNoticeRow) {
  return {
    id: n.id,
    source: n.source,
    sourceLabel: SOURCE_LABELS[n.source] ?? n.source,
    externalId: n.external_id,
    title: n.title,
    description: n.description,
    reason: n.reason,
    category: n.category,
    plmState: n.plm_state,
    requestedBy: n.requested_by,
    needDate: n.need_date,
    affectedItems: n.affected_items ?? [],
    receivedAt: new Date(n.received_at).toISOString(),
    product: n.product_id
      ? { id: n.product_id, name: n.product_name ?? "", model: n.product_model }
      : null,
    productMatch: n.product_match,
    status: statusOf(n),
    error: n.intake_error,
    change: n.change_id
      ? { id: n.change_display_id ?? n.change_id, status: n.change_status }
      : null,
  };
}
export type PlmNoticeView = ReturnType<typeof toView>;

// --- Settings -----------------------------------------------------------------

export async function getPlmSettings() {
  return {
    autoAssess: await getSetting<boolean>(AUTO_ASSESS_KEY, false),
    connector: activePlmConnector().label,
  };
}

export async function updatePlmSettings(input: { autoAssess: boolean }) {
  const before = await getSetting<boolean>(AUTO_ASSESS_KEY, false);
  await setSetting(AUTO_ASSESS_KEY, input.autoAssess);
  await logAuditEvent({
    source: "settings-updated",
    detail: {
      key: AUTO_ASSESS_KEY,
      before,
      after: input.autoAssess,
      at: new Date().toISOString(),
    },
  });
  return getPlmSettings();
}

// --- Intake --------------------------------------------------------------------

export async function listPlmNotices(): Promise<PlmNoticeView[]> {
  return (await listNotices()).map(toView);
}

function productSearchText(
  n: Pick<PlmNoticeInput, "title" | "description" | "affectedItems">,
) {
  return [
    n.title,
    n.description,
    ...n.affectedItems.map((i) => `${i.partNumber} ${i.name ?? ""}`),
  ].join("\n");
}

export async function ingestNotice(
  source: string,
  input: PlmNoticeInput,
): Promise<{ notice: PlmNoticeView; created: boolean }> {
  const newId = await insertNotice(source, input);
  if (!newId) {
    const existing = await findNoticeId(source, input.externalId);
    return { notice: toView(await getNotice(existing!)), created: false };
  }

  try {
    const match = await resolveProductFromText(productSearchText(input));
    await setNoticeProduct(newId, match.product?.id ?? null, {
      matchedBy: match.matchedBy,
      evidence: match.product?.evidence ?? [],
      candidates: match.candidates.map((c) => ({
        id: c.id,
        name: c.name,
        model: c.model,
      })),
    });
  } catch (err) {
    logger.warn(
      `Product matching failed for ${input.externalId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  let notice = await getNotice(newId);
  if (
    notice.product_id &&
    (await getSetting<boolean>(AUTO_ASSESS_KEY, false))
  ) {
    try {
      return {
        notice: await startAssessment(newId, undefined, "auto"),
        created: true,
      };
    } catch (err) {
      logger.warn(
        `Auto-assessment failed for ${input.externalId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      notice = await getNotice(newId);
    }
  }
  return { notice: toView(notice), created: true };
}

export async function pullFromPlm() {
  const connector = activePlmConnector();
  let incoming: PlmNoticeInput[];
  try {
    incoming = await connector.fetchChangeNotices();
  } catch (err) {
    throw new AppError(
      `Couldn't read from ${connector.label}: ${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  }
  let added = 0;
  for (const n of incoming) {
    const { created } = await ingestNotice(connector.source, n);
    if (created) added += 1;
  }
  return {
    source: connector.label,
    fetched: incoming.length,
    added,
    notices: await listPlmNotices(),
  };
}

function changeDescription(n: PlmNoticeRow, sourceLabel: string): string {
  const items = (n.affected_items ?? []).map((i) => {
    const rev =
      i.fromRevision || i.toRevision
        ? ` (rev ${i.fromRevision ?? "?"} → ${i.toRevision ?? "?"})`
        : "";
    return `- ${i.partNumber}${i.name ? ` ${i.name}` : ""}${rev}${i.change ? `: ${i.change}` : ""}`;
  });
  return [
    `PLM change notice ${n.external_id} — source: ${sourceLabel}${n.plm_state ? ` — PLM state: ${n.plm_state}` : ""}`,
    `Title: ${n.title}`,
    n.category ? `Category: ${n.category}` : "",
    n.reason ? `Reason for change: ${n.reason}` : "",
    "",
    n.description,
    items.length ? `\nAffected items:\n${items.join("\n")}` : "",
    n.requested_by || n.need_date
      ? `\nRequested by: ${n.requested_by ?? "—"}${n.need_date ? `; need date: ${n.need_date}` : ""}`
      : "",
  ]
    .filter((l) => l !== "")
    .join("\n")
    .slice(0, MAX_DESCRIPTION);
}

/** Creates the change request from the notice and queues the AI assessment. */
export async function startAssessment(
  noticeId: string,
  productId?: string,
  trigger: "manual" | "auto" = "manual",
): Promise<PlmNoticeView> {
  if (productId) await getProductById(productId); // 404 for an unknown product, before anything changes
  if (!(await claimNotice(noticeId, productId))) {
    const current = await getNotice(noticeId);
    if (current.change_id) return toView(current); // already started — nothing to do
    throw new ConflictError(
      "The assessment for this notice is already being started.",
    );
  }

  const notice = await getNotice(noticeId);
  if (!notice.product_id) {
    await markNoticeFailed(
      noticeId,
      "Choose the product this change notice is about.",
      "New",
    );
    throw new ValidationError(
      "Couldn't tell which product this change notice is about — choose the product first.",
    );
  }

  const sourceLabel = SOURCE_LABELS[notice.source] ?? notice.source;
  try {
    const result = await submitChangeRequest({
      productId: notice.product_id,
      title: `${notice.external_id} · ${notice.title}`,
      changeDescription: changeDescription(notice, sourceLabel),
      owner: notice.requested_by ?? undefined,
      productDetection: {
        source: "plm-change-notice",
        chosenBy: productId ? "RA" : "part-number match",
        ...(notice.product_match ?? {}),
      },
    });
    await markNoticeLinked(noticeId, result.changeId);
    await logAuditEvent({
      changeId: result.changeId,
      source: "plm-change-notice",
      detail: {
        plmSource: notice.source,
        externalId: notice.external_id,
        receivedAt: notice.received_at,
        trigger,
        affectedItems: notice.affected_items,
      },
    });
  } catch (err) {
    await markNoticeFailed(
      noticeId,
      err instanceof Error ? err.message : String(err),
    );
    throw err;
  }
  return toView(await getNotice(noticeId));
}
