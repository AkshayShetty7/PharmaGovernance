import { useNavigate, useParams } from "react-router-dom";
import { Circle } from "lucide-react";
import { RiskPill } from "../../components/Pill";
import ViewToggle from "../../components/ViewToggle";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import type { ChangeRequestDetail } from "../../data/types";
import { formatDate } from "../../utils/formatDate";
import {
  AffectedItemsSection,
  ComplianceTable,
  RegulatoryDecisions,
  RiskImpactSection,
} from "../../components/GovernanceSections";
import { SubmissionAction } from "../../components/SubmissionAction";

export default function FinalReport() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <FinalReportView id={id} detail={detail} />}</WithChangeRequest>;
}

function FinalReportView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const navigate = useNavigate();

  return (
    <div>
      <div className="card report-head">
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <div className="breadcrumb">Final Change Assessment Report · Audit-Ready</div>
            <ViewToggle id={id} active="detailed" />
          </div>
          <div className="report-title-row">
            <h1 className="page-title" style={{ margin: 0 }}>
              {id} — {detail.title}
            </h1>
            {detail.changeType && <span className="pill pill-blue pill-plain">{detail.changeType}</span>}
          </div>
          <p className="page-subtitle">
            Generated {formatDate(detail.submittedDate)} · Compiled from AI impact, regulatory and compliance analysis
          </p>
        </div>
      </div>

      <div className="card">
        <div className="report-section-title">
          <span className="card-title">Compliance Check — US FDA vs EU MDR</span>
        </div>
        <ComplianceTable items={detail.regulatoryDecisions} />
      </div>

      <div className="report-grid">
        <div className="card">
          <div className="report-section-title">
            <span className="report-section-num">1</span>
            <span className="card-title">Change Summary</span>
          </div>
          <div className="kv-list">
            <div className="kv-row"><span className="kv-label">Product</span><span className="kv-value">{detail.product}</span></div>
            <div className="kv-row"><span className="kv-label">Change Type</span><span className="kv-value">{detail.changeType ?? "—"}</span></div>
            <div className="kv-row"><span className="kv-label">Submitted On</span><span className="kv-value">{formatDate(detail.submittedDate)}</span></div>
            <div className="kv-row"><span className="kv-label">Owner</span><span className="kv-value">{detail.owner}</span></div>
            <div className="kv-row">
              <span className="kv-label">Overall Impact</span>
              <span className="kv-value"><RiskPill level={detail.impactLevel} /> {detail.impactScore}%</span>
            </div>
          </div>
          <p style={{ fontSize: 13, lineHeight: 1.7, color: "var(--ink-500)", marginTop: 14 }}>
            {detail.description || detail.analysisSummary}
          </p>
        </div>

        <div className="card">
          <div className="report-section-title" style={{ justifyContent: "space-between" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="report-section-num">2</span>
              <span className="card-title">Regulatory Impact</span>
            </span>
            <span className="btn-ghost" style={{ cursor: "pointer" }} onClick={() => navigate(`/change-requests/${id}/regulatory-impact`)}>View all →</span>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Authority</th>
                <th>Impact</th>
                <th>Required Action</th>
              </tr>
            </thead>
            <tbody>
              {detail.authorities.slice(0, 4).map((a) => (
                <tr key={a.authority}>
                  <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{a.authority}</td>
                  <td><RiskPill level={a.impact} /></td>
                  <td>{a.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="report-grid-2">
        <div className="card">
          <div className="report-section-title">
            <span className="report-section-num">3</span>
            <span className="card-title">Recommended Actions</span>
          </div>
          {[...detail.immediateActions, ...detail.regulatoryActions].map((a) => (
            <div className="checklist-row" key={a}>
              <Circle />
              {a}
            </div>
          ))}
        </div>

        <div className="card">
          <div className="report-section-title">
            <span className="report-section-num">4</span>
            <span className="card-title">Approvals</span>
          </div>
          {detail.approvers.length === 0 && (
            <p style={{ fontSize: 13, color: "var(--ink-500)" }}>No approvers assigned yet.</p>
          )}
          {detail.approvers.map((a) => (
            <div className="approval-row" key={a.role}>
              <span>{a.role}</span>
              <span style={{ color: a.status === "Approved" ? "var(--green-600)" : "var(--ink-400)", fontWeight: 600 }}>
                {a.status}
              </span>
            </div>
          ))}
        </div>
      </div>

      {(detail.regulatoryDecisions?.length || detail.riskImpact || detail.affectedItems) ? (
        <div className="card">
          <div className="report-section-title">
            <span className="report-section-num">5</span>
            <span className="card-title">Decision, Risk &amp; Traceability</span>
          </div>
          <div style={{ fontSize: 13.5, lineHeight: 1.6, color: "var(--ink-700)" }}>
            <RegulatoryDecisions
              items={detail.regulatoryDecisions}
              renderAction={(d) => <SubmissionAction changeId={id} decision={d} />}
            />
            <RiskImpactSection risk={detail.riskImpact} />
            <AffectedItemsSection items={detail.affectedItems} />
          </div>
        </div>
      ) : (
        <div className="card" style={{ fontSize: 13, color: "var(--ink-500)" }}>
          This assessment was generated before decision, risk and traceability sections existed — re-run the analysis to add them.
        </div>
      )}

      <p style={{ fontSize: 12, color: "var(--ink-400)" }}>
        AI-generated assessment — not a regulatory decision. A qualified regulatory affairs reviewer must confirm the final call.
      </p>
    </div>
  );
}
