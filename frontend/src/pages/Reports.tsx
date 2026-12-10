import { useSearchParams } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import CertificationTracking from "./certifications/CertificationTracking";
import ComplianceValidationReport from "./reports/ComplianceValidationReport";
import ComponentImpactReport from "./reports/ComponentImpactReport";
import "./certifications/certifications.css";

const TABS = [
  { key: "certifications", label: "Certification Tracking" },
  { key: "compliance", label: "Compliance Validation" },
  { key: "components", label: "Product / Component Impact" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function Reports() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "certifications") as TabKey;

  // The component list fills the page with its table scrolling inside; the part detail view scrolls normally.
  const fill = tab === "components" && !params.get("part");

  return (
    <div className={fill ? "fill-page" : undefined}>
      <PageHeader
        breadcrumb="Reports"
        title="Reports"
        subtitle="Certification tracking, compliance validation results and component impact across products."
        action={
          <div className="step-tabs header-tabs" role="tablist" aria-label="Report">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                className={"step-tab" + (tab === t.key ? " active" : "")}
                onClick={() => setParams({ tab: t.key })}
              >
                {t.label}
              </button>
            ))}
          </div>
        }
      />
      {tab === "certifications" && <CertificationTracking embedded />}
      {tab === "compliance" && <ComplianceValidationReport />}
      {tab === "components" && <ComponentImpactReport />}
    </div>
  );
}
