import { Fragment, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, RefreshCw, Play, ExternalLink } from "lucide-react";
import { useToast } from "../components/Toast";
import PageHeader from "../components/PageHeader";
import LoadState from "../components/LoadState";
import { Pill } from "../components/Pill";
import AutoAssessToggle from "../components/AutoAssessToggle";
import { api, type ApiProduct, type PlmNotice, type PlmNoticeStatus } from "../api/client";
import { formatDate, formatDateTime } from "../utils/formatDate";
import Select from "../components/Select";

const POLL_MS = 5000;

const STATUS_COLOR: Record<PlmNoticeStatus, "gray" | "amber" | "blue" | "green" | "red" | "purple"> = {
  New: "blue",
  "Needs product": "purple",
  Starting: "amber",
  Assessing: "amber",
  Assessed: "green",
  "Assessment failed": "red",
  "Intake failed": "red",
};

/**
 * PLM Inbox: change notices arriving from PLM (Windchill). RA checks the notice
 * and the matched product, then starts the regulatory assessment — which
 * creates the change request and runs the AI analysis.
 */
export default function PlmInbox() {
  const navigate = useNavigate();
  const [notices, setNotices] = useState<PlmNotice[] | null>(null);
  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Action results show as toasts (slide-in, bottom-right) instead of a box that pushes the page down.
  const toast = useToast();
  const setMessage = (m: { kind: "ok" | "error"; text: string } | null) => {
    if (m) (m.kind === "ok" ? toast.success : toast.error)(m.text);
  };
  const [busy, setBusy] = useState<string | null>(null); // "pull" or a notice id
  const [open, setOpen] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setNotices(await api.listPlmNotices());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load the PLM inbox.");
    }
  }, []);

  useEffect(() => {
    load();
    api.listProducts().then(setProducts).catch(() => setProducts([]));
  }, [load]);

  // Keep statuses fresh while assessments are running.
  const running = (notices ?? []).some((n) => n.status === "Assessing" || n.status === "Starting");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [running, load]);

  const pull = async () => {
    setBusy("pull");
    setMessage(null);
    try {
      const r = await api.pullPlmNotices();
      setNotices(r.notices);
      setMessage({
        kind: "ok",
        text: r.added
          ? `${r.added} new change notice${r.added === 1 ? "" : "s"} received from ${r.source}.`
          : `No new change notices in ${r.source}.`,
      });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Couldn't reach PLM." });
    } finally {
      setBusy(null);
    }
  };

  const start = async (n: PlmNotice) => {
    setBusy(n.id);
    setMessage(null);
    try {
      const updated = await api.startPlmAssessment(n.id, chosen[n.id] || undefined);
      setNotices((list) => (list ?? []).map((x) => (x.id === updated.id ? updated : x)));
      setMessage({ kind: "ok", text: `Assessment started for ${n.externalId} as ${updated.change?.id ?? "a new change request"}.` });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Couldn't start the assessment." });
      load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="plm-page fill-page">
      <PageHeader
        breadcrumb="PLM Inbox"
        title="PLM Inbox"
        subtitle="Change notices from PLM. Start the regulatory assessment to create the change request and run the AI analysis."
        action={
          <button className="btn btn-primary" onClick={pull} disabled={busy === "pull"}>
            <RefreshCw className={busy === "pull" ? "plm-sync-spin" : undefined} /> {busy === "pull" ? "Checking…" : "Check PLM for new notices"}
          </button>
        }
      />

      <div className="card" style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
        <AutoAssessToggle />
        <div className="muted-note" style={{ maxWidth: 420 }}>
          Source: Windchill demo feed (fictional notices in Windchill's format). The real Windchill connection plugs in
          here once the client gives access.
        </div>
      </div>


      <LoadState
        loading={!notices && !loadError}
        error={loadError}
        onRetry={load}
        empty={notices && notices.length === 0 ? "No change notices yet. Click “Check PLM for new notices”." : undefined}
        compact
      >
        <div className="card plm-table-card scroll-card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th />
                  <th>Change notice</th>
                  <th>Product</th>
                  <th>Affected parts</th>
                  <th>Category</th>
                  <th>Requested by</th>
                  <th>Need date</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(notices ?? []).map((n) => {
                  const expanded = open === n.id;
                  const candidates = n.productMatch?.candidates ?? [];
                  return (
                    <Fragment key={n.id}>
                      <tr className="clickable" onClick={() => setOpen(expanded ? null : n.id)}>
                        <td style={{ width: 24 }}>
                          <ChevronRight size={16} className={"plm-chev" + (expanded ? " open" : "")} />
                        </td>
                        <td>
                          <div className="mono">{n.externalId}</div>
                          <div style={{ fontSize: 12.5 }}>{n.title}</div>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {n.product ? (
                            <>
                              {n.product.name}
                              <div className="muted-note">
                                {n.product.model}
                                {n.productMatch?.matchedBy ? ` · matched by ${n.productMatch.matchedBy}` : ""}
                              </div>
                            </>
                          ) : n.change ? (
                            "—"
                          ) : (
                            <Select
                              className="inline-select"
                              value={chosen[n.id] ?? ""}
                              onChange={(e) => setChosen((c) => ({ ...c, [n.id]: e.target.value }))}
                            >
                              <option value="">Choose product…</option>
                              {(candidates.length ? candidates : products).map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                  {p.model ? ` (${p.model})` : ""}
                                </option>
                              ))}
                            </Select>
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {n.affectedItems.map((i) => i.partNumber).join(", ") || "—"}
                        </td>
                        <td>{n.category ?? "—"}</td>
                        <td>{n.requestedBy ?? "—"}</td>
                        <td>{formatDate(n.needDate)}</td>
                        <td>
                          <Pill color={STATUS_COLOR[n.status]}>{n.status}</Pill>
                          {n.error && !n.change && <div className="muted-note" style={{ color: "var(--red-600)" }}>{n.error}</div>}
                        </td>
                        <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: "nowrap" }}>
                          {n.change ? (
                            <button className="btn btn-secondary" onClick={() => navigate(`/change-requests/${encodeURIComponent(n.change!.id)}/countries`)}>
                              <ExternalLink /> {n.change.id}
                            </button>
                          ) : (
                            <button
                              className="btn btn-primary"
                              disabled={busy !== null || n.status === "Starting" || (!n.product && !chosen[n.id])}
                              onClick={() => start(n)}
                            >
                              <Play /> {busy === n.id ? "Starting…" : "Start assessment"}
                            </button>
                          )}
                        </td>
                      </tr>
                      <tr className={"plm-detail-row" + (expanded ? " open" : "")} aria-hidden={!expanded}>
                        <td />
                        <td colSpan={8}>
                          <div className="plm-detail">
                            <div className="plm-detail-inner">
                            <div className="plm-detail-body">
                            <div style={{ fontSize: 13, lineHeight: 1.55, margin: "4px 0 10px" }}>{n.description}</div>
                            {n.reason && (
                              <div style={{ fontSize: 12.5, marginBottom: 8 }}>
                                <strong>Reason:</strong> {n.reason}
                              </div>
                            )}
                            {n.affectedItems.length > 0 && (
                              <table className="data-table" style={{ marginBottom: 8 }}>
                                <thead>
                                  <tr>
                                    <th>Part</th>
                                    <th>Name</th>
                                    <th>Revision</th>
                                    <th>Change</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {n.affectedItems.map((i) => (
                                    <tr key={i.partNumber}>
                                      <td className="mono">{i.partNumber}</td>
                                      <td>{i.name ?? "—"}</td>
                                      <td>{i.fromRevision || i.toRevision ? `${i.fromRevision ?? "?"} → ${i.toRevision ?? "?"}` : "—"}</td>
                                      <td>{i.change ?? "—"}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                            <div className="muted-note">
                              {n.sourceLabel}
                              {n.plmState ? ` · PLM state: ${n.plmState}` : ""} · received {formatDateTime(n.receivedAt)}
                              {n.productMatch?.evidence?.length ? ` · product evidence: ${n.productMatch.evidence.join(", ")}` : ""}
                            </div>
                            </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </LoadState>
    </div>
  );
}
