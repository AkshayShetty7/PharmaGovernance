import { useNavigate, useParams } from "react-router-dom";
import { Sparkles, ArrowRight } from "lucide-react";
import ChangeRequestHeader from "../../components/ChangeRequestHeader";
import { RiskPill, StatusPill } from "../../components/Pill";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import { ComplianceTable } from "../../components/GovernanceSections";
import type { ChangeRequestDetail } from "../../data/types";

export default function RegulatoryImpact() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <RegulatoryImpactView id={id} detail={detail} />}</WithChangeRequest>;
}

function RegulatoryImpactView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const navigate = useNavigate();

  const high = detail.authorities.filter((a) => a.impact === "High").length;
  const medium = detail.authorities.filter((a) => a.impact === "Medium").length;
  const low = detail.authorities.filter((a) => a.impact === "Low").length;

  return (
    <div>
      <ChangeRequestHeader
        id={id}
        crumb={`Change Request · ${id} — ${detail.title.toUpperCase()}`}
        title="Regulatory Impact Analysis"
        subtitle="Impact assessed across every health authority where the product is registered."
        active="regulatory-impact"
      />

      <div className="card">
        <div className="card-title" style={{ marginBottom: 4 }}>Compliance Check — US FDA vs EU MDR</div>
        <p style={{ fontSize: 12.5, color: "var(--ink-500)", margin: "0 0 12px" }}>
          Does this change need regulator approval, what must be documented if not, and what is always required.
        </p>
        <ComplianceTable items={detail.regulatoryDecisions} />
      </div>

      <div className="detail-grid" style={{ gridTemplateColumns: "1fr 280px" }}>
        <div className="card">
          <div className="card-title" style={{ marginBottom: 14 }}>Global Regulatory Footprint</div>
          {detail.authorities.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--ink-500)" }}>No health authorities were assessed.</p>
          ) : (
            <div className="footprint-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))" }}>
              {detail.authorities.map((a) => (
                <div
                  key={a.authority}
                  className={"footprint-cell " + a.impact.toLowerCase()}
                  title={`${a.authority} · ${a.region}: ${a.impact}`}
                  style={{
                    aspectRatio: "auto",
                    padding: "10px 8px",
                    color: "var(--on-chart)",
                    fontSize: 12,
                    fontWeight: 600,
                    textAlign: "center",
                  }}
                >
                  {a.authority}
                  <div style={{ fontWeight: 400, fontSize: 11, opacity: 0.9 }}>{a.region}</div>
                </div>
              ))}
            </div>
          )}
          <div className="legend-row">
            <span className="legend-item"><span className="legend-swatch" style={{ background: "var(--chart-red)" }} /> High impact market</span>
            <span className="legend-item"><span className="legend-swatch" style={{ background: "var(--chart-amber)" }} /> Medium impact</span>
            <span className="legend-item"><span className="legend-swatch" style={{ background: "var(--chart-green)" }} /> Low impact</span>
          </div>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 14 }}>Regulatory Summary</div>
          <div style={{ fontSize: 12.5, color: "var(--ink-400)", marginBottom: 4 }}>Total Authorities</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: "var(--ink-900)", marginBottom: 14 }}>
            {detail.authorities.length}
          </div>
          <div className="summary-tiles">
            <div className="summary-tile red">
              <span className="num">{high}</span>
              <span className="lbl">High Impact</span>
            </div>
            <div className="summary-tile amber">
              <span className="num">{medium}</span>
              <span className="lbl">Medium Impact</span>
            </div>
            <div className="summary-tile green">
              <span className="num">{low}</span>
              <span className="lbl">Low Impact</span>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title" style={{ marginBottom: 6 }}>Health Authority Impact</div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Health Authority</th>
                <th>Impact</th>
                <th>Required Action</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {detail.authorities.map((a) => (
                <tr key={a.authority}>
                  <td className="mono">{a.authority} · {a.region}</td>
                  <td><RiskPill level={a.impact} /></td>
                  <td>{a.action}</td>
                  <td><StatusPill status={a.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="ai-insight">
          <div className="ai-insight-text">
            <Sparkles />
            <span>
              <strong>AI insight:</strong> {detail.aiInsight}
            </span>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
        <button className="btn btn-primary" onClick={() => navigate(`/change-requests/${id}/countries`)}>
          View Country Plan <ArrowRight />
        </button>
      </div>
    </div>
  );
}