import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from "lucide-react";
import { Pill } from "./Pill";
import type {
  AffectedItems,
  RegulatoryDecision,
  RequirementStatus,
  RiskImpact,
  SubmissionDecision,
  YesNoUnclear,
} from "../data/types";

/**
 * Governance sections of an assessment: the per-market submission decision,
 * ISO 14971 risk impact and affected items. Shared by the
 * chat view and the final report. `C` renders text with [S#] citation chips.
 */
type Render = (text?: string) => ReactNode;
const plain: Render = (t) => t ?? "";

const DECISION_COLOR: Record<SubmissionDecision, "red" | "amber" | "green" | "purple"> = {
  "Submission required": "red",
  "Notification required": "amber",
  "No submission — document to file": "green",
  "Needs RA review": "purple",
};

function Answer({ value }: { value: YesNoUnclear }) {
  const style = { display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 600, whiteSpace: "nowrap" as const };
  if (value === "Yes") return <span style={{ ...style, color: "var(--ink-900)" }}><CheckCircle2 size={14} /> Yes</span>;
  if (value === "No") return <span style={{ ...style, color: "var(--ink-900)" }}><XCircle size={14} /> No</span>;
  return <span style={{ ...style, color: "var(--amber-600, #d97706)" }}><HelpCircle size={14} /> Unclear</span>;
}

function Title({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-900)", margin: "18px 0 6px" }}>{children}</div>;
}

function Unverified() {
  return (
    <span title="Not found in this product's records — check before relying on it" style={{ color: "var(--amber-600, #d97706)", fontSize: 12, fontWeight: 600 }}>
      <AlertTriangle size={12} style={{ verticalAlign: -2 }} /> not in records
    </span>
  );
}

export function RegulatoryDecisions({
  items,
  C = plain,
  renderAction,
}: {
  items?: RegulatoryDecision[];
  C?: Render;
  /** Rendered at the bottom of each authority's box (e.g. "Prepare FDA submission"). */
  renderAction?: (d: RegulatoryDecision) => ReactNode;
}) {
  if (!items?.length) return null;
  return (
    <>
      <Title>Regulatory decision</Title>
      {items.map((d) => (
        <div key={d.authority} className="chat-card">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
            <strong style={{ color: "var(--ink-900)" }}>{d.authority}</strong>
            {d.region && <span style={{ color: "var(--ink-400)", fontSize: 12.5 }}>{d.region}</span>}
            {d.decision && <Pill color={DECISION_COLOR[d.decision] ?? "gray"}>{d.decision}</Pill>}
            {d.pathway && <span style={{ fontSize: 12.5, color: "var(--ink-500)" }}>Pathway: {d.pathway}</span>}
          </div>
          {d.rationale && <div style={{ marginBottom: d.decisionPath.length ? 8 : 0 }}>{C(d.rationale)}</div>}
          {d.decisionPath.length > 0 && (
            <table className="data-table" style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Decision question</th>
                  <th style={{ width: 90 }}>Answer</th>
                  <th>Why</th>
                </tr>
              </thead>
              <tbody>
                {d.decisionPath.map((q, i) => (
                  <tr key={i}>
                    <td>{q.question}</td>
                    <td><Answer value={q.answer} /></td>
                    <td>{C(q.note)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {renderAction?.(d)}
        </div>
      ))}
    </>
  );
}

const REQUIREMENT_COLOR: Record<RequirementStatus, "green" | "red" | "amber"> = {
  "On file": "green",
  Missing: "red",
  "Needs check": "amber",
};

/** US first, then EU, then anything else — stable column order. */
function marketRank(d: RegulatoryDecision): number {
  const t = `${d.authority} ${d.region}`;
  if (/\bFDA\b|United States/i.test(t)) return 0;
  if (/\bMDR\b|European|\bEU\b/i.test(t)) return 1;
  return 2;
}

const cellStyle = { verticalAlign: "top" as const, fontSize: 13, lineHeight: 1.55 };

/**
 * The compliance check per market, as three rows:
 *  1. Does the change need regulator approval? (verdict + pathway)
 *  2. If not, what must be documented instead?
 *  3. What is always required, whatever the verdict?
 * Older reports lack rows 2–3; they get a "re-run" hint instead of empty cells.
 */
export function ComplianceTable({ items, C = plain }: { items?: RegulatoryDecision[]; C?: Render }) {
  const cols = [...(items ?? [])].sort((a, b) => marketRank(a) - marketRank(b));
  if (!cols.length) {
    return (
      <p style={{ fontSize: 13, color: "var(--ink-500)", margin: 0 }}>
        No compliance verdict in this assessment — re-run the analysis to generate it.
      </p>
    );
  }
  const hasNewRows = cols.some((d) => d.ifNoSubmission || d.alwaysRequired?.length);

  return (
    <>
      <div className="table-wrap">
        <table className="data-table" style={{ tableLayout: "fixed" }}>
          <thead>
            <tr>
              <th style={{ width: 190 }}>Question</th>
              {cols.map((d) => (
                <th key={d.authority}>
                  {d.authority}
                  {d.region && <span style={{ fontWeight: 400, color: "var(--ink-400)" }}> · {d.region}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...cellStyle, fontWeight: 600, color: "var(--ink-900)" }}>
                Is the change big enough to need regulator approval?
              </td>
              {cols.map((d) => (
                <td key={d.authority} style={cellStyle}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 4 }}>
                    <Pill color={DECISION_COLOR[d.decision] ?? "gray"}>{d.decision}</Pill>
                    {d.pathway && <span style={{ color: "var(--ink-500)" }}>{d.pathway}</span>}
                  </div>
                  {d.guardNote && (
                    <div style={{ color: "var(--amber-600, #d97706)", fontSize: 12.5, marginBottom: 4 }}>
                      <AlertTriangle size={12} style={{ verticalAlign: -2 }} /> {d.guardNote}
                    </div>
                  )}
                  {d.rationale && <div style={{ color: "var(--ink-700)" }}>{C(d.rationale)}</div>}
                </td>
              ))}
            </tr>

            {hasNewRows && (
              <tr>
                <td style={{ ...cellStyle, fontWeight: 600, color: "var(--ink-900)" }}>If not, what then?</td>
                {cols.map((d) => (
                  <td key={d.authority} style={cellStyle}>
                    {d.ifNoSubmission ? (
                      <>
                        <div style={{ marginBottom: 4 }}>
                          <strong style={{ color: "var(--ink-900)" }}>{d.ifNoSubmission.documentType || "Internal documentation"}</strong>{" "}
                          {d.decision === "No submission — document to file" ? (
                            <Pill color="green" plain>applies</Pill>
                          ) : (
                            <span style={{ color: "var(--ink-400)", fontSize: 12 }}> — only if no submission is needed</span>
                          )}
                        </div>
                        {d.ifNoSubmission.mustInclude.length > 0 && (
                          <ul style={{ margin: 0, paddingLeft: 18 }}>
                            {d.ifNoSubmission.mustInclude.map((m, i) => <li key={i}>{C(m)}</li>)}
                          </ul>
                        )}
                      </>
                    ) : (
                      <span style={{ color: "var(--ink-400)" }}>—</span>
                    )}
                  </td>
                ))}
              </tr>
            )}

            {hasNewRows && (
              <tr>
                <td style={{ ...cellStyle, fontWeight: 600, color: "var(--ink-900)" }}>Always required</td>
                {cols.map((d) => (
                  <td key={d.authority} style={cellStyle}>
                    {d.alwaysRequired?.length ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {d.alwaysRequired.map((r, i) => (
                          <div key={i}>
                            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                              <strong style={{ color: "var(--ink-900)" }}>{r.item}</strong>
                              <Pill color={REQUIREMENT_COLOR[r.status] ?? "amber"}>{r.status}</Pill>
                            </div>
                            {r.requirement && <div style={{ color: "var(--ink-500)", fontSize: 12.5 }}>{C(r.requirement)}</div>}
                            {r.evidence && <div style={{ color: "var(--ink-400)", fontSize: 12 }}>{C(r.evidence)}</div>}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: "var(--ink-400)" }}>—</span>
                    )}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!hasNewRows && (
        <p style={{ fontSize: 12.5, color: "var(--ink-500)", margin: "8px 0 0" }}>
          This assessment predates the full compliance check — re-run the analysis to add the "If not, what then?" and
          "Always required" rows.
        </p>
      )}
      <p style={{ fontSize: 12, color: "var(--ink-400)", margin: "8px 0 0" }}>
        Statuses are the AI's reading of the product dossier ("On file" = evidence seen) — confirm before relying on them.
      </p>
    </>
  );
}

export function RiskImpactSection({ risk, C = plain }: { risk?: RiskImpact; C?: Render }) {
  if (!risk) return null;
  return (
    <>
      <Title>Risk management impact (ISO 14971)</Title>
      {risk.summary && <p style={{ margin: "0 0 8px" }}>{C(risk.summary)}</p>}
      {risk.hazards.length > 0 && (
        <table className="data-table" style={{ fontSize: 13 }}>
          <thead>
            <tr>
              <th>Hazard</th>
              <th>Current risk</th>
              <th>After change</th>
              <th>Risk control affected</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {risk.hazards.map((h, i) => (
              <tr key={`${h.id}-${i}`}>
                <td>
                  <strong style={{ color: "var(--ink-900)" }}>{h.id || "—"}</strong>
                  {h.description && <div style={{ color: "var(--ink-500)" }}>{h.description}</div>}
                </td>
                <td>{h.currentRisk || "—"}</td>
                <td>{h.postChangeRisk || "—"}</td>
                <td><Answer value={h.riskControlAffected} /></td>
                <td>{C(h.notes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, marginTop: 8 }}>
        <span>Risk file update required: <Answer value={risk.riskFileUpdateRequired} /></span>
        {risk.newHazards.length > 0 && <span>Possible new hazards: {risk.newHazards.join("; ")}</span>}
      </div>
    </>
  );
}

export function AffectedItemsSection({ items }: { items?: AffectedItems }) {
  if (!items || (!items.bomLines.length && !items.documents.length && !items.certificates.length)) return null;
  return (
    <>
      <Title>Affected items</Title>
      {items.bomLines.length > 0 && (
        <table className="data-table" style={{ fontSize: 13, marginBottom: 10 }}>
          <thead>
            <tr><th>BOM part</th><th>Description</th><th>Change</th></tr>
          </thead>
          <tbody>
            {items.bomLines.map((b, i) => (
              <tr key={`${b.partNumber}-${i}`}>
                <td><strong style={{ color: "var(--ink-900)" }}>{b.partNumber}</strong> {!b.verified && <Unverified />}</td>
                <td>{b.description}</td>
                <td>{b.change}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {items.certificates.length > 0 && (
        <table className="data-table" style={{ fontSize: 13, marginBottom: 10 }}>
          <thead>
            <tr><th>Certificate / approval</th><th>Issuer</th><th>Action</th></tr>
          </thead>
          <tbody>
            {items.certificates.map((c, i) => (
              <tr key={`${c.certNumber}-${i}`}>
                <td>
                  <strong style={{ color: "var(--ink-900)" }}>{c.certType}</strong> {c.certNumber}{" "}
                  {!c.verified && <Unverified />}
                </td>
                <td>{c.authority || "—"}</td>
                <td>{c.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {items.documents.length > 0 && (
        <table className="data-table" style={{ fontSize: 13 }}>
          <thead>
            <tr><th>Controlled document</th><th>Type</th><th>Action</th></tr>
          </thead>
          <tbody>
            {items.documents.map((d, i) => (
              <tr key={`${d.name}-${i}`}>
                <td><strong style={{ color: "var(--ink-900)" }}>{d.name}</strong></td>
                <td>{d.type}</td>
                <td>{d.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
