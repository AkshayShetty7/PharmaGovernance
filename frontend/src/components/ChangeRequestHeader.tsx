import StepTabs from "./StepTabs";
import ViewToggle from "./ViewToggle";
import { FlowSummary, tabStatuses, useChangeFlow } from "./FlowTracker";
import { ChangeLinksLine } from "./SharedComponentImpact";

export default function ChangeRequestHeader({
  id,
  crumb,
  title,
  subtitle,
  active,
}: {
  id: string;
  crumb: string;
  title: string;
  subtitle: string;
  active: string;
}) {
  // Progress is refreshed whenever the user switches tab.
  const { steps, scope } = useChangeFlow(id, active);

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 12,
        }}
      >
        <div className="breadcrumb">{crumb}</div>
        <ViewToggle id={id} active="detailed" />
      </div>
      <h1 className="page-title">{title}</h1>
      <p className="page-subtitle" style={{ marginBottom: 12 }}>
        {subtitle}
      </p>
      <ChangeLinksLine id={id} />
      <FlowSummary steps={steps} scope={scope} />
      <StepTabs id={id} active={active} status={tabStatuses(steps)} />
    </div>
  );
}
