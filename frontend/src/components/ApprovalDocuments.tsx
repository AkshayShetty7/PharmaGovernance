import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FileCheck2, Loader2, Play } from "lucide-react";
import { api, type ApprovalDocStatus, type ApprovalPackage } from "../api/client";
import { Pill } from "./Pill";
import { peek, remember } from "../api/cache";

const STATUS: Record<ApprovalDocStatus, { label: string; color: "gray" | "blue" | "green" | "amber" | "red" }> = {
  "not-started": { label: "Not started", color: "gray" },
  draft: { label: "Draft ready", color: "blue" },
  submitted: { label: "Submitted", color: "green" },
  "out-of-date": { label: "Out of date", color: "amber" },
  queued: { label: "Queued", color: "gray" },
  running: { label: "Generating", color: "blue" },
  failed: { label: "Failed", color: "red" },
};

const SPIN = "@keyframes spin{to{transform:rotate(360deg)}} .spin{animation:spin 1s linear infinite}";
const MAX_AUTHORITIES = 3;

/**
 * Tab 1, inside "Affected SKUs": which of the 12 documents need to go for approval
 * again for this change, to which authorities, and how many affected SKUs they cover.
 */
export default function ApprovalDocuments({ id }: { id: string }) {
  const ck = `approval-docs:${id}`;
  const [data, setData] = useState<ApprovalPackage | null>(() => peek<ApprovalPackage>(ck) ?? null);
  const [loading, setLoading] = useState(() => !peek(ck));
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!peek(ck)) setLoading(true);
    api
      .getApprovalDocuments(id)
      .then((d) => !cancelled && setData(remember(ck, d)))
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [id, tick]);

  const wrap = {} as const;

  if (loading)
    return (
      <div style={{ ...wrap, display: "flex", alignItems: "center", gap: 8, color: "var(--ink-500)", fontSize: 13 }}>
        <Loader2 size={16} className="spin" /> Working out which documents need approval…
        <style>{SPIN}</style>
      </div>
    );
  if (!data || !data.documents.length) return null;

  const c = data.documentCounts;
  const approval = data.documents.filter((d) => d.group === "approval");
  const internal = data.documents.filter((d) => d.group === "internal");
  const notNeeded = data.documents.filter((d) => d.group === "not-needed");
  const gen = `/change-requests/${encodeURIComponent(id)}/generated-documents`;
  const toGenerate = approval.filter((d) => d.status === "not-started" || d.status === "out-of-date" || d.status === "failed");

  const generate = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.generateDocs(id, toGenerate.map((d) => d.type));
      setMsg({ ok: true, text: `Generating ${toGenerate.map((d) => d.code).join(", ")} — about 20–60 seconds each. Open Generated Documents to follow progress.` });
      setTimeout(() => setTick((t) => t + 1), 1500);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Could not start generation." });
    } finally {
      setBusy(false);
    }
  };
  const withDocs = (data.skus ?? []).filter((x) => x.documents.length).length;

  return (
    <div style={wrap}>
      <div className="card-title" style={{ marginBottom: 6 }}>
        <FileCheck2 size={15} style={{ verticalAlign: -2 }} /> Documents to submit again —{" "}
        <span style={{ color: c.approval ? "var(--red-600)" : "var(--green-600)" }}>{c.approval} of {c.total}</span> need approval
      </div>

      {!data.ready && <div className="muted-note" style={{ marginBottom: 8 }}>Country decisions aren't made yet — the list may grow once they are.</div>}

      {approval.length === 0 ? (
        <div className="muted-note" style={{ marginBottom: 8 }}>None of the {c.total} documents has to go to an authority for this change.</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Send for approval to</th>
                <th>Affected SKUs covered</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {approval.map((d) => {
                const shown = d.authorities.slice(0, MAX_AUTHORITIES).join(", ");
                const more = d.authorities.length - MAX_AUTHORITIES;
                return (
                  <tr key={d.type} title={d.reason ?? undefined}>
                    <td style={{ fontWeight: 600 }}>
                      <span className="mono" style={{ fontWeight: 400 }}>{d.code}</span> {d.title}
                    </td>
                    <td title={d.authorities.join(", ")}>
                      {shown}
                      {more > 0 && <span className="muted-note"> + {more} more</span>}
                    </td>
                    <td>{d.skus || "—"}</td>
                    <td><Pill color={STATUS[d.status].color}>{STATUS[d.status].label}</Pill></td>
                    <td><Link to={gen}>Generate / edit ›</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {toGenerate.length > 0 && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
          <button className="btn btn-primary" disabled={busy} onClick={generate}>
            {busy ? <Loader2 className="spin" /> : <Play />} Generate the {toGenerate.length} document{toGenerate.length === 1 ? "" : "s"} for approval
          </button>
          <span className="muted-note" style={{ fontSize: 12 }}>{toGenerate.map((d) => d.code).join(", ")} · AI drafts, reviewed before sending</span>
        </div>
      )}
      {msg && (
        <div className={msg.ok ? "" : "alert-box"} style={{ fontSize: 13, marginTop: 8, color: msg.ok ? "var(--green-600)" : undefined }}>{msg.text}</div>
      )}

      {approval.length > 0 && withDocs > 0 && (
        <div style={{ marginTop: 10, fontSize: 13 }}>
          {withDocs} of {(data.skus ?? []).length} affected SKUs need documents for approval —{" "}
          the documents per SKU are in the “Documents to generate &amp; send” column of the SKU list below.
        </div>
      )}

      <div style={{ fontSize: 12.5, color: "var(--ink-500)", marginTop: 8, lineHeight: 1.7 }}>
        {internal.length > 0 && (
          <div title={internal.map((d) => `${d.code}: ${d.reason ?? ""}`).join("\n")}>
            <strong>Update internally only ({internal.length}):</strong> {internal.map((d) => d.title).join(" · ")}
          </div>
        )}
        {notNeeded.length > 0 && (
          <div title={notNeeded.map((d) => `${d.code}: ${d.reason ?? ""}`).join("\n")}>
            <strong>Not needed for this change ({notNeeded.length}):</strong> {notNeeded.map((d) => d.code).join(" · ")}
          </div>
        )}
        <div style={{ fontSize: 11.5, color: "var(--ink-400)" }}>Demo rule set — Regulatory Affairs confirms which documents go to each authority.</div>
      </div>
      <style>{SPIN}</style>
    </div>
  );
}
