import { Fragment, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import ViewToggle from "../../components/ViewToggle";
import {
  Sparkles, Paperclip, ExternalLink, ChevronDown, ChevronRight, Send, ShieldCheck, SquarePen, CheckCircle2, AlertTriangle, Loader2,
} from "lucide-react";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import { RiskPill } from "../../components/Pill";
import { api } from "../../api/client";
import { useApi } from "../../api/useApi";
import type { ChangeRequestDetail, Source } from "../../data/types";
import {
  AffectedItemsSection,
  RegulatoryDecisions,
  RiskImpactSection,
} from "../../components/GovernanceSections";
import { SubmissionAction } from "../../components/SubmissionAction";

export default function ChangeChat() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <ChatView id={id} detail={detail} />}</WithChangeRequest>;
}

const KIND_LABEL: Record<Source["kind"], string> = {
  regulation: "Regulation",
  guidance: "Guidance",
  "fda-record": "FDA record",
  "product-document": "Technical file",
  "product-data": "Product data",
  "change-document": "Your upload",
};

/** Renders text with [S1] / [S1, S3] markers turned into clickable citation chips. */
function Cited({ text, sources, onCite }: { text?: string; sources: Map<string, Source>; onCite: (id: string) => void }) {
  if (!text) return null;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/\s?\[(S\d+(?:\s*,\s*S\d+)*)\]/g)) {
    parts.push(text.slice(last, m.index));
    const ids = m[1].split(/\s*,\s*/);
    parts.push(
      <Fragment key={`${m.index}`}>
        {ids.map((sid) => {
          const s = sources.get(sid);
          return (
            <button
              key={sid}
              type="button"
              className="cite-chip"
              title={s ? `${s.title}` : "Source not found"}
              onClick={() => onCite(sid)}
              disabled={!s}
            >
              {sid.slice(1)}
            </button>
          );
        })}
      </Fragment>
    );
    last = (m.index ?? 0) + m[0].length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-900)", marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}

function ChatView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const navigate = useNavigate();
  const attachments = useApi(() => api.listChangeAttachments(id), [id]);
  const sources = detail.sources ?? [];
  const byId = new Map(sources.map((s) => [s.id, s]));
  const cited = (detail.citedSourceIds ?? []).filter((sid) => byId.has(sid));
  const citedSet = new Set(cited);
  const uncited = sources.filter((s) => !citedSet.has(s.id));

  const [highlight, setHighlight] = useState<string | null>(null);
  const [showUncited, setShowUncited] = useState(false);
  const [openExcerpt, setOpenExcerpt] = useState<string | null>(null);
  const [status, setStatus] = useState(detail.status ?? "");
  const [panel, setPanel] = useState<null | "review" | "approval">(null);
  const [assignee, setAssignee] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentMsg, setSentMsg] = useState<string | null>(null);

  const onCite = (sid: string) => {
    if (!citedSet.has(sid)) setShowUncited(true);
    setHighlight(sid);
    setOpenExcerpt(sid);
    setTimeout(() => document.getElementById(`src-${sid}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
    setTimeout(() => setHighlight((h) => (h === sid ? null : h)), 2500);
  };
  const C = (t?: string) => <Cited text={t} sources={byId} onCite={onCite} />;

  const closed = ["Approved", "Rejected"].includes(status);
  const send = async () => {
    if (!panel) return;
    setSending(true);
    setSendError(null);
    try {
      const r = await api.requestReview(id, { action: panel, assignee: assignee.trim() || undefined, note: note.trim() || undefined });
      setStatus(r.status);
      setSentMsg(`Sent for ${panel}${assignee.trim() ? ` to ${assignee.trim()}` : ""}. Status: ${r.status}.`);
      setPanel(null);
      setAssignee("");
      setNote("");
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Could not send.");
    } finally {
      setSending(false);
    }
  };

  const recommendations = [...(detail.immediateActions ?? []), ...(detail.regulatoryActions ?? [])];

  return (
    <div className="cc-page">
      {/* Header — stays at the top; only the conversation below scrolls */}
      <div className="cc-head">
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, color: "var(--ink-400)" }}>
            {detail.id} · {detail.product}
            {detail.targetMarkets?.length ? ` · ${detail.targetMarkets.join(" + ")}` : ""}
          </div>
          <div style={{ fontSize: 18, fontWeight: 700, color: "var(--ink-900)" }}>{detail.title}</div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <ViewToggle id={id} active="chat" />
        </div>
      </div>

      <div className="cc-scroll">
      {/* User message */}
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
        <div className="chat-user">
          {detail.description}
          {(attachments.data?.length ?? 0) > 0 && (
            <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
              {attachments.data!.map((a) => (
                <span key={a.id} className="chat-file">
                  <Paperclip size={12} /> {a.fileName}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Assistant message */}
      <div style={{ display: "flex", gap: 12, marginTop: 22 }}>
        <span className="chat-avatar">
          <Sparkles size={15} />
        </span>
        <div style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.7, color: "var(--ink-700)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
            <span style={{ fontWeight: 700, color: "var(--ink-900)" }}>Regulatory impact:</span>
            <RiskPill level={detail.impactLevel} />
            <span style={{ fontSize: 12.5, color: "var(--ink-500)" }}>
              score {detail.impactScore}/100
            </span>
          </div>

          <p style={{ margin: 0 }}>{C(detail.analysisSummary)}</p>

          <RegulatoryDecisions
            items={detail.regulatoryDecisions}
            C={C}
            renderAction={(d) => <SubmissionAction changeId={id} decision={d} />}
          />

          {detail.authorities?.length > 0 && (
            <Section title="By health authority">
              {detail.authorities.map((a) => (
                <div key={a.authority} className="chat-card">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <strong style={{ color: "var(--ink-900)" }}>{a.authority}</strong>
                    <span style={{ color: "var(--ink-400)", fontSize: 12.5 }}>{a.region}</span>
                    <RiskPill level={a.impact} />
                  </div>
                  <div>{C(a.action)}</div>
                </div>
              ))}
            </Section>
          )}

          <RiskImpactSection risk={detail.riskImpact} C={C} />
          <AffectedItemsSection items={detail.affectedItems} />

          {detail.aiInsight && (
            <Section title="Key insight">
              <div className="chat-insight">{C(detail.aiInsight)}</div>
            </Section>
          )}

          {[
            ["Required activities", detail.requiredActivities],
            ["Missing documents", detail.missingDocuments],
            ["Compliance risks", detail.complianceRisks],
            ["Recommended actions", recommendations],
          ].map(([title, items]) =>
            (items as string[])?.length ? (
              <Section key={title as string} title={title as string}>
                <ul style={{ margin: 0, paddingLeft: 20 }}>
                  {(items as string[]).map((t, i) => (
                    <li key={i}>{C(t)}</li>
                  ))}
                </ul>
              </Section>
            ) : null
          )}

          {detail.topRisks?.length > 0 && (
            <Section title="Top risks">
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {detail.topRisks.map((r) => (
                  <div key={r.name} style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <span>{r.name}</span>
                    <RiskPill level={r.severity} />
                  </div>
                ))}
              </div>
            </Section>
          )}

          {detail.effortEstimate?.length > 0 && (
            <Section title="Estimated effort">
              <table className="data-table">
                <tbody>
                  {detail.effortEstimate.map((e) => (
                    <tr key={e.task}>
                      <td>{e.task}</td>
                      <td>{e.owner}</td>
                      <td>{e.duration}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}

          {/* Sources */}
          <Section title={`Sources${sources.length ? ` (${cited.length} cited, ${sources.length} consulted)` : ""}`}>
            {sources.length === 0 ? (
              <div style={{ fontSize: 13, color: "var(--ink-500)" }}>
                No sources were recorded for this analysis (it was created before citations were added). Re-submit the change to get cited sources.
              </div>
            ) : (
              <>
                {cited.length === 0 && (
                  <div className="alert-box" style={{ marginTop: 0 }}>
                    <AlertTriangle />
                    The AI didn't cite specific sources in this answer — treat its conclusions as unsupported until reviewed.
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {cited.map((sid) => (
                    <SourceRow key={sid} s={byId.get(sid)!} highlight={highlight === sid} open={openExcerpt === sid}
                      onToggle={() => setOpenExcerpt((o) => (o === sid ? null : sid))} />
                  ))}
                </div>
                {uncited.length > 0 && (
                  <>
                    <button type="button" className="chat-link-btn" onClick={() => setShowUncited((v) => !v)}>
                      {showUncited ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Also consulted, not cited ({uncited.length})
                    </button>
                    {showUncited && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
                        {uncited.map((s) => (
                          <SourceRow key={s.id} s={s} muted highlight={highlight === s.id} open={openExcerpt === s.id}
                            onToggle={() => setOpenExcerpt((o) => (o === s.id ? null : s.id))} />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </Section>

          <div style={{ fontSize: 12, color: "var(--ink-400)", marginTop: 16 }}>
            AI-generated assessment — not a regulatory decision. A qualified regulatory affairs reviewer must confirm the final call.
          </div>
        </div>
      </div>

      </div>

      {/* Bottom action bar — stays at the bottom */}
      <div className="chat-actions">
        {sentMsg && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--green-600)", fontSize: 13, marginBottom: 8 }}>
            <CheckCircle2 size={15} /> {sentMsg}
          </div>
        )}
        {panel && (
          <div className="chat-panel">
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Send for {panel === "review" ? "regulatory review" : "approval"}</div>
            <input type="text" placeholder="Reviewer / approver name or email (optional)" value={assignee} onChange={(e) => setAssignee(e.target.value)} className="chat-input" />
            <textarea placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="chat-input" />
            {sendError && <div style={{ color: "var(--red-600)", fontSize: 12.5, marginBottom: 6 }}>{sendError}</div>}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button className="btn btn-secondary" onClick={() => setPanel(null)} disabled={sending}>Cancel</button>
              <button className="btn btn-primary" onClick={send} disabled={sending}>
                {sending ? <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} /> : <Send size={15} />} Send
              </button>
            </div>
            <div style={{ fontSize: 11.5, color: "var(--ink-400)", marginTop: 6 }}>
              Recorded in the audit trail. No email is sent yet — there is no user/notification system.
            </div>
          </div>
        )}
        <div style={{ display: "flex", gap: 8, justifyContent: "space-between", flexWrap: "wrap" }}>
          <button className="btn btn-secondary" onClick={() => navigate("/change-requests/new")}>
            <SquarePen size={15} /> New change request
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-secondary" disabled={closed || sending || status === "Regulatory Review"} onClick={() => setPanel("review")}>
              <Send size={15} /> Send for review
            </button>
            <button className="btn btn-primary" disabled={closed || sending || status === "Pending Approval"} onClick={() => setPanel("approval")}>
              <ShieldCheck size={15} /> Send for approval
            </button>
          </div>
        </div>
      </div>
      <style>{"@keyframes spin{to{transform:rotate(360deg)}}"}</style>
    </div>
  );
}

function SourceRow({ s, highlight, open, onToggle, muted }: { s: Source; highlight: boolean; open: boolean; onToggle: () => void; muted?: boolean }) {
  return (
    <div id={`src-${s.id}`} className={"chat-source" + (highlight ? " highlight" : "") + (muted ? " muted" : "")}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <span className="cite-chip static">{s.id.slice(1)}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="chat-kind">{KIND_LABEL[s.kind] ?? s.kind}{s.market ? ` · ${s.market}` : ""}</span>
            {s.url ? (
              <a href={s.url} target="_blank" rel="noreferrer" style={{ color: "var(--ink-900)", fontWeight: 500 }}>
                {s.title} <ExternalLink size={12} style={{ verticalAlign: -1 }} />
              </a>
            ) : (
              <span style={{ color: "var(--ink-900)", fontWeight: 500 }}>{s.title}</span>
            )}
          </div>
          {s.excerpt && (
            <>
              <button type="button" className="chat-link-btn" onClick={onToggle}>
                {open ? "Hide excerpt" : "Show excerpt"}
              </button>
              {open && <div className="chat-excerpt">“{s.excerpt}”</div>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
