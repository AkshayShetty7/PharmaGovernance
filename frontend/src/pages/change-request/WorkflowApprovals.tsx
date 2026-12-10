import { useNavigate, useParams } from "react-router-dom";
import { Check, ArrowRight } from "lucide-react";
import PageHeader from "../../components/PageHeader";
import ViewToggle from "../../components/ViewToggle";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import type { ChangeRequestDetail } from "../../data/types";
import { formatDate } from "../../utils/formatDate";

export default function WorkflowApprovals() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <WorkflowApprovalsView id={id} detail={detail} />}</WithChangeRequest>;
}

function WorkflowApprovalsView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const navigate = useNavigate();

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <ViewToggle id={id} active="detailed" />
      </div>
      <PageHeader
        breadcrumb={`Change Request · ${id} — ${detail.product.toUpperCase()}`}
        title="Workflow & Approvals"
        subtitle="Track this change through review, sign-off and implementation."
      />

      <div className="card" style={{ overflowX: "auto" }}>
        <div className="stepper-row" style={{ minWidth: 900 }}>
          {detail.workflow.map((step, i) => (
            <div key={step.step} style={{ display: "flex", alignItems: "flex-start", flex: i < detail.workflow.length - 1 ? 1 : "0 0 auto" }}>
              <div className="stepper-step">
                <div className={"stepper-circle " + step.status}>
                  {step.status === "done" ? <Check /> : step.step}
                </div>
                <div className="stepper-name">{step.name}</div>
                <div className={"stepper-meta" + (step.status === "active" ? " active" : "")}>
                  {step.date ? formatDate(step.date) : step.meta}
                </div>
              </div>
              {i < detail.workflow.length - 1 && (
                <div className={"stepper-line" + (step.status === "done" ? " done" : "")} />
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-title" style={{ marginBottom: 4 }}>Approvers</div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Reviewer</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {detail.approvers.length === 0 && (
                <tr>
                  <td colSpan={3} style={{ color: "var(--ink-500)" }}>No approvers assigned yet.</td>
                </tr>
              )}
              {detail.approvers.map((a) => (
                <tr key={a.role}>
                  <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{a.role}</td>
                  <td>{a.reviewer}</td>
                  <td>
                    <span className={a.status === "Approved" ? "status-dot green" : "status-dot gray"}>
                      {a.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}>
        <button className="btn btn-primary" onClick={() => navigate(`/change-requests/${id}/report`)}>
          View Final Change Assessment Report <ArrowRight />
        </button>
      </div>
    </div>
  );
}
