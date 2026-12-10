import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BookOpen, ChevronRight, ArrowRight } from "lucide-react";
import ChangeRequestHeader from "../../components/ChangeRequestHeader";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import SharedComponentImpact from "../../components/SharedComponentImpact";
import type { ChangeRequestDetail } from "../../data/types";

export default function ProductKnowledge() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <ProductKnowledgeView id={id} detail={detail} />}</WithChangeRequest>;
}

function ProductKnowledgeView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const navigate = useNavigate();
  const [openKey, setOpenKey] = useState<string | null>("specifications");

  return (
    <div>
      <ChangeRequestHeader
        id={id}
        crumb={`Change Request · ${id} — ${detail.title.toUpperCase()}`}
        title="Product Knowledge"
        subtitle="AI gathers context on the affected product from every connected enterprise system."
        active="product-knowledge"
      />

      <SharedComponentImpact id={id} asCard />

      <div className="detail-grid">
        <div className="stack">
          <div className="card">
            <div className="card-title" style={{ marginBottom: 14 }}>Product Overview</div>
            <div className="product-overview-head">
              <div className="product-icon">
                <BookOpen size={20} />
              </div>
              <div>
                <div style={{ fontWeight: 600, color: "var(--ink-900)" }}>{detail.product}</div>
                <div style={{ fontSize: 12.5, color: "var(--ink-400)" }}>
                  Model {detail.model} · {detail.version}
                </div>
              </div>
            </div>
            <div className="kv-list">
              <div className="kv-row">
                <span className="kv-label">Product Line</span>
                <span className="kv-value">{detail.productLine}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Risk Class</span>
                <span className="kv-value">{detail.riskClass}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Markets</span>
                <span className="kv-value">{detail.markets}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Assessed For</span>
                <span className="kv-value">
                  {(detail.targetMarkets ?? ["US", "EU"])
                    .map((m) => (m === "US" ? "US (FDA)" : m === "EU" ? "EU (MDR)" : m))
                    .join(" · ")}
                </span>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title" style={{ marginBottom: 6 }}>Data Sources</div>
            {detail.dataSources.map((ds) => (
              <div className="data-source-row" key={ds.name}>
                <span>{ds.name}</span>
                <span className={"status-dot " + (ds.connected ? "green" : "gray")}>
                  {ds.connected ? "Connected" : "Not connected"}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 4 }}>Product Information</div>
          {detail.description && (
            <div className="disclosure open">
              <div className="disclosure-head">Proposed Change</div>
              <div className="disclosure-body" style={{ whiteSpace: "pre-wrap" }}>{detail.description}</div>
            </div>
          )}
          <div>
            {detail.productInfo.map((section) => {
              const open = openKey === section.key;
              return (
                <div className={"disclosure" + (open ? " open" : "")} key={section.key}>
                  <div className="disclosure-head" onClick={() => setOpenKey(open ? null : section.key)}>
                    {section.title}
                    <ChevronRight />
                  </div>
                  {open && <div className="disclosure-body">{section.body}</div>}
                </div>
              );
            })}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
            <button
              className="btn btn-primary"
              onClick={() => navigate(`/change-requests/${id}/ai-impact`)}
            >
              Continue to AI Impact Assessment <ArrowRight />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
