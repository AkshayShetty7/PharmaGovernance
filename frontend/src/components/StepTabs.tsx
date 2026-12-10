import { useNavigate } from "react-router-dom";
import { TabStatusIcon, type TabStatus } from "./FlowTracker";

export interface StepTabDef {
  key: string;
  label: string;
  path: string;
}

export const CHANGE_REQUEST_STEPS: StepTabDef[] = [
  {
    key: "product-knowledge",
    label: "1 · Product Knowledge",
    path: "product-knowledge",
  },
  { key: "ai-impact", label: "2 · AI Impact", path: "ai-impact" },
  {
    key: "regulatory-impact",
    label: "3 · Regulatory Impact",
    path: "regulatory-impact",
  },
  { key: "countries", label: "4 · Country Plan", path: "countries" },
  {
    key: "compliance-gaps",
    label: "5 · Compliance Gaps",
    path: "compliance-gaps",
  },
  {
    key: "recommendations",
    label: "6 · Recommendations",
    path: "recommendations",
  },
  {
    key: "generated-documents",
    label: "7 · Generated Documents",
    path: "generated-documents",
  },
];

export default function StepTabs({
  id,
  active,
  status = {},
}: {
  id: string;
  active: string;
  /** Optional progress per tab key (done / running / waiting / failed), shown as a small icon. */
  status?: Record<string, TabStatus>;
}) {
  const navigate = useNavigate();
  return (
    <div className="step-tabs">
      {CHANGE_REQUEST_STEPS.map((step) => {
        const s = status[step.key];
        return (
          <div
            key={step.key}
            className={"step-tab" + (step.key === active ? " active" : "")}
            onClick={() => navigate(`/change-requests/${id}/${step.path}`)}
            title={s ? `${STATUS_TEXT[s.status]} — ${s.detail}` : undefined}
          >
            {step.label}
            {s && <TabStatusIcon status={s} />}
          </div>
        );
      })}
    </div>
  );
}

const STATUS_TEXT: Record<TabStatus["status"], string> = {
  done: "Done",
  active: "Running",
  waiting: "Waiting for RA",
  failed: "Failed",
};
