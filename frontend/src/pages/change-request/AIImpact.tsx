import { useNavigate, useParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import ChangeRequestHeader from "../../components/ChangeRequestHeader";
import ProgressRing from "../../components/ProgressRing";
import { RiskPill } from "../../components/Pill";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import { AffectedItemsSection, RiskImpactSection } from "../../components/GovernanceSections";
import type { ChangeRequestDetail } from "../../data/types";

export default function AIImpact() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <AIImpactView id={id} detail={detail} />}</WithChangeRequest>;
}

function AIImpactView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const navigate = useNavigate();

  const items = detail.affectedItems;
  const hasItems = !!items && (items.bomLines.length > 0 || items.documents.length > 0 || items.certificates.length > 0);
  const hasRisk = !!detail.riskImpact;

  const facts = [
    { label: "Product", value: [detail.product, detail.model].filter(Boolean).join(" · ") },
    { label: "Change type", value: detail.changeType },
    { label: "Markets assessed", value: (detail.targetMarkets ?? []).join(", ") || detail.markets },
    { label: "Risk class", value: detail.riskClass },
  ].filter((f) => f.value);

  return (
    <div>
      <ChangeRequestHeader
        id={id}
        crumb={`Change Request · ${id} — ${detail.title.toUpperCase()}`}
        title="AI Impact Assessment"
        subtitle="Core AI-generated analysis of how this change ripples through the product record."
        active="ai-impact"
      />

      {/* Row 1: score + summary, same height */}
      <div className="ai-top-grid">
        <div className="card impact-hero">
          <RiskPill level={detail.impactLevel} />
          <ProgressRing percent={detail.impactScore} />
        </div>

        <div className="card ai-summary-card">
          <div className="card-title" style={{ marginBottom: 10 }}>Analysis Summary</div>
          <p style={{ fontSize: 13.5, lineHeight: 1.7, color: "var(--ink-600)", margin: 0 }}>{detail.analysisSummary}</p>
          {facts.length > 0 && (
            <div className="ai-fact-row">
              {facts.map((f) => (
                <div key={f.label} className="ai-fact">
                  <span className="ai-fact-label">{f.label}</span>
                  <span className="ai-fact-value">{f.value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Row 2: impact by category, cards stretch across the full width */}
      {detail.categoryImpacts.length > 0 && (
        <>
          <div className="card-title" style={{ margin: "20px 0 12px" }}>Impact by Category</div>
          <div className="impact-category-grid ai-category-grid">
            {detail.categoryImpacts.map((cat) => (
              <div className="impact-category-card" key={cat.name}>
                <div className="impact-category-head">
                  <span className="impact-category-name">{cat.name}</span>
                  <RiskPill level={cat.level} />
                </div>
                {cat.facts.map((f) => (
                  <div className="impact-fact" key={f.label}>
                    <span>{f.label}</span>
                    <strong>{f.value}</strong>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Row 3: what the change touches + ISO 14971 risk view (side by side when both exist) */}
      {(hasItems || hasRisk) && (
        <div className={hasItems && hasRisk ? "ai-two-col" : undefined}>
          {hasItems && (
            <div className="card ai-section-card">
              <AffectedItemsSection items={items} />
            </div>
          )}
          {hasRisk && (
            <div className="card ai-section-card">
              <RiskImpactSection risk={detail.riskImpact} />
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
        <button className="btn btn-primary" onClick={() => navigate(`/change-requests/${id}/regulatory-impact`)}>
          View Regulatory Impact Analysis <ArrowRight />
        </button>
      </div>
    </div>
  );
}
