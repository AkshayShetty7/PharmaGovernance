import { useNavigate, useParams } from "react-router-dom";
import { Sparkles, ArrowRight } from "lucide-react";
import ChangeRequestHeader from "../../components/ChangeRequestHeader";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import type { ChangeRequestDetail } from "../../data/types";

export default function Recommendations() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <RecommendationsView id={id} detail={detail} />}</WithChangeRequest>;
}

function RecommendationsView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const navigate = useNavigate();

  return (
    <div>
      <ChangeRequestHeader
        id={id}
        crumb={`Change Request · ${id} — ${detail.title.toUpperCase()}`}
        title="AI Recommendations"
        subtitle="Next steps and guidance based on the full impact and regulatory analysis."
        active="recommendations"
      />

      <div className="chart-row" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
        <div className="card">
          <div className="card-title" style={{ marginBottom: 14 }}>Immediate Actions</div>
          <div className="numbered-list">
            {detail.immediateActions.map((a, i) => (
              <div className="numbered-item" key={a}>
                <span className="numbered-badge">{i + 1}</span>
                {a}
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 14 }}>Regulatory Actions</div>
          <div className="numbered-list">
            {detail.regulatoryActions.map((a, i) => (
              <div className="numbered-item" key={a}>
                <span className="numbered-badge blue">{i + 1}</span>
                {a}
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 4 }}>Estimated Effort</div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Task</th>
                <th>Owner</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              {detail.effortEstimate.map((row) => (
                <tr key={row.task}>
                  <td>{row.task}</td>
                  <td>{row.owner}</td>
                  <td>{row.duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ai-assistant-bar">
        <div className="ai-assistant-left">
          <div className="ai-assistant-icon">
            <Sparkles size={18} />
          </div>
          <div>
            <div className="ai-assistant-title">AI Assistant</div>
            <div className="ai-assistant-text">
              Want a detailed impact report, or a side-by-side comparison of the old vs. new specifications?
            </div>
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => navigate(`/change-requests/${id}/report`)}>
          Generate Report
        </button>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn btn-primary" onClick={() => navigate(`/change-requests/${id}/workflow`)}>
          Proceed to Workflow & Approvals <ArrowRight />
        </button>
      </div>
    </div>
  );
}
