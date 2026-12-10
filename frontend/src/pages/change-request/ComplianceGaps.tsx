import { Fragment } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, FileWarning, AlertTriangle, ArrowRight } from "lucide-react";
import ChangeRequestHeader from "../../components/ChangeRequestHeader";
import { RiskPill } from "../../components/Pill";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import type { ChangeRequestDetail } from "../../data/types";

const matrixColors = [
  ["var(--heat-mid)", "var(--heat-high)", "var(--heat-crit)"], // High row
  ["var(--heat-low)", "var(--heat-mid)", "var(--heat-high)"], // Medium row
  ["var(--heat-low)", "var(--heat-low)", "var(--heat-mid)"], // Low row
];
const rowLabels = ["High", "Medium", "Low"];
const colLabels = ["Low", "Medium", "High"];

export default function ComplianceGaps() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <ComplianceGapsView id={id} detail={detail} />}</WithChangeRequest>;
}

function ComplianceGapsView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const navigate = useNavigate();

  return (
    <div>
      <ChangeRequestHeader
        id={id}
        crumb={`Change Request · ${id} — ${detail.title.toUpperCase()}`}
        title="Compliance Gap Analysis"
        subtitle="Gaps, risks and required actions the AI identified before this change can ship."
        active="compliance-gaps"
      />

      <div className="gap-summary-grid">
        <div className="gap-summary-card">
          <div className="gap-summary-icon" style={{ background: "var(--blue-100)", color: "var(--blue-600)" }}>
            <CheckCircle2 />
          </div>
          <div style={{ fontSize: 13, color: "var(--ink-400)", marginBottom: 2 }}>Required Activities</div>
          <div className="gap-summary-num">{detail.requiredActivities.length}</div>
          <ul className="gap-summary-list">
            {detail.requiredActivities.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>

        <div className="gap-summary-card">
          <div className="gap-summary-icon" style={{ background: "var(--amber-100)", color: "var(--amber-600)" }}>
            <FileWarning />
          </div>
          <div style={{ fontSize: 13, color: "var(--ink-400)", marginBottom: 2 }}>Missing Documents</div>
          <div className="gap-summary-num">{detail.missingDocuments.length}</div>
          <ul className="gap-summary-list">
            {detail.missingDocuments.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>

        <div className="gap-summary-card">
          <div className="gap-summary-icon" style={{ background: "var(--red-100)", color: "var(--red-600)" }}>
            <AlertTriangle />
          </div>
          <div style={{ fontSize: 13, color: "var(--ink-400)", marginBottom: 2 }}>Compliance Risks</div>
          <div className="gap-summary-num">{detail.complianceRisks.length}</div>
          <ul className="gap-summary-list">
            {detail.complianceRisks.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="detail-grid" style={{ gridTemplateColumns: "1fr 380px" }}>
        <div className="card">
          <div className="card-title" style={{ marginBottom: 4 }}>Risk Matrix</div>
          <div className="risk-matrix">
            <div className="risk-matrix-corner" />
            {colLabels.map((c) => (
              <div className="risk-matrix-col-label" key={c}>{c}</div>
            ))}
            {rowLabels.map((row, r) => (
              <Fragment key={row}>
                <div className="risk-matrix-row-label">{row}</div>
                {colLabels.map((_, c) => (
                  <div
                    key={row + c}
                    className="risk-matrix-cell"
                    style={{ background: matrixColors[r][c] }}
                  />
                ))}
              </Fragment>
            ))}
            <div className="risk-matrix-axis-label">Severity →</div>
          </div>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 4 }}>Top Risks</div>
          {detail.topRisks.map((risk) => (
            <div className="top-risk-row" key={risk.name}>
              {risk.name}
              <RiskPill level={risk.severity} />
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
        <button className="btn btn-primary" onClick={() => navigate(`/change-requests/${id}/recommendations`)}>
          View AI Recommendations <ArrowRight />
        </button>
      </div>
    </div>
  );
}