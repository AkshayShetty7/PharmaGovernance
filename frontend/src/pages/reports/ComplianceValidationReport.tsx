import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Plus, ShieldCheck } from "lucide-react";
import LoadState from "../../components/LoadState";
import { CertStatusPill, Pill } from "../../components/Pill";
import { useApi } from "../../api/useApi";
import { certificationApi, type CertRef } from "../../api/certifications";
import { overallColor, POLICY_SHORT } from "../../api/compliance";
import { formatDate, formatDateTime } from "../../utils/formatDate";
import { Select } from "../certifications/CertificationTracking";
import { DonutCard, Kpi, StackedBars } from "./ReportParts";
import { OVERALL_HEX } from "./reportColors";
import { ComplianceTrend, TopGapsChart } from "./Charts";

const STATUSES = ["Compliant", "Gaps found", "Needs review"];

/**
 * Aggregates stored Compliance Validation runs (latest per product + policy).
 * Validation itself is still run from the Compliance Validation page.
 */
export default function ComplianceValidationReport() {
  const navigate = useNavigate();
  const data = useApi(certificationApi.complianceReport);
  const [geo, setGeo] = useState("");
  const [status, setStatus] = useState("");
  const d = data.data;
  const rows = useMemo(
    () => (d?.rows ?? []).filter((r) => (!geo || r.geography === geo) && (!status || r.overallStatus === status)),
    [d, geo, status],
  );

  return (
    <LoadState
      loading={data.loading}
      error={data.error}
      onRetry={data.reload}
      skeleton="stats"
      empty={d && d.rows.length === 0 && d.pending.length === 0 ? "No Compliance Validation runs yet" : undefined}
      emptyHint="Validate a product against US FDA or EU MDR to see results here."
      emptyIcon={ShieldCheck}
      emptyAction={{ label: "New validation", icon: Plus, onClick: () => navigate("/compliance") }}
    >
      {d && (
        <>
          <div className="stat-grid six">
            <Kpi label="Products Assessed" value={d.summary.productsAssessed} sub={`${d.summary.assessments} product / policy results`} />
            <Kpi label="Compliant" value={d.summary.compliant} tone="green" />
            <Kpi label="Gaps Found" value={d.summary.gapsFound} tone="red" />
            <Kpi label="Needs Review" value={d.summary.needsReview} tone="amber" />
            <Kpi label="Assessments Pending" value={d.summary.assessmentsPending} sub="Certified (US/EU), never validated" />
            <Kpi label="Documents Requiring Update" value={d.summary.documentsRequiringUpdate} />
          </div>

          <div className="chart-row" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
            <DonutCard title="Compliance status distribution" data={d.byStatus.map((s) => ({ ...s, color: OVERALL_HEX[s.label] }))} />
            <StackedBars title="Compliance by geography" rows={d.byGeography} keys={STATUSES} colors={OVERALL_HEX} />
            <StackedBars title="Compliance by regulatory authority" rows={d.byAuthority} keys={STATUSES} colors={OVERALL_HEX} />
          </div>

          <div className="ct-chart-grid">
            <TopGapsChart gaps={d.topGaps ?? []} />
            <ComplianceTrend trend={d.trend ?? []} />
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title">Compliance Validation results by product</div>
              <span className="muted-note">Latest run per product and policy · {rows.length} of {d.rows.length}</span>
            </div>
            <div className="filter-grid">
              <Select label="Geography" value={geo} onChange={(e) => setGeo(e.target.value)} options={[...new Set(d.rows.map((r) => r.geography))].map((g) => [g, g])} />
              <Select label="Overall status" value={status} onChange={(e) => setStatus(e.target.value)} options={STATUSES.map((s) => [s, s])} />
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th><th>Geography</th><th>Regulatory Authority</th><th>Certification</th><th>Validation Date</th>
                    <th>Requirements</th><th>Compliant</th><th>Partial</th><th>Non-Compliant</th><th>Docs to Change</th>
                    <th>Overall Status</th><th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.validationId} className="clickable" onClick={() => navigate(`/compliance/validations/${r.validationId}`)}>
                      <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{r.productName}</td>
                      <td>{r.geography} <span className="muted-note">({POLICY_SHORT[r.policy]})</span></td>
                      <td>{r.authority}</td>
                      <td style={{ fontSize: 12.5 }}>{r.certifications.map((c) => c.label).join(", ") || "—"}</td>
                      <td>
                        {formatDateTime(r.validationDate)}
                        <div className="muted-note">{r.purpose === "renewal-reassessment" ? "Renewal reassessment" : "Validation"} · {r.runStatus}</div>
                      </td>
                      <td>{r.requirementsEvaluated}</td>
                      <td>{r.compliant}</td>
                      <td>{r.partiallyCompliant}</td>
                      <td>{r.nonCompliant}</td>
                      <td>{r.documentsRequiringChanges}{r.missingDocuments ? ` + ${r.missingDocuments} missing` : ""}</td>
                      <td><Pill color={overallColor[r.overallStatus]}>{r.overallStatus}</Pill></td>
                      <td><ChevronRight className="row-chevron" /></td>
                    </tr>
                  ))}
                  {rows.length === 0 && <tr><td colSpan={12} className="muted-note">No results match.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className="ct-two-col">
            <CertTable title="Certifications requiring document remediation" rows={d.remediation} empty="No certified product has open document changes." />
            <CertTable title="Upcoming renewals with compliance gaps" rows={d.upcomingWithGaps} empty="No upcoming renewal with gaps or missing validation." />
          </div>
        </>
      )}
    </LoadState>
  );
}

function CertTable({ title, rows, empty }: { title: string; rows: CertRef[]; empty: string }) {
  const navigate = useNavigate();
  return (
    <div className="card" style={{ marginBottom: 0 }}>
      <div className="card-title" style={{ marginBottom: 10 }}>{title}</div>
      {rows.length === 0 ? (
        <p className="muted-note">{empty}</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Product</th><th>Geography</th><th>Expiry</th><th>Status</th><th>Compliance</th><th>Docs</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => navigate(`/certifications/${r.id}`)}>
                  <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{r.productName}</td>
                  <td>{r.geography}</td>
                  <td>{r.expiresOn ? formatDate(r.expiresOn) : "No expiry"}</td>
                  <td><CertStatusPill status={r.status} /></td>
                  <td>{r.complianceStatus ? <Pill color={overallColor[r.complianceStatus]}>{r.complianceStatus}</Pill> : <span className="muted-note">Not validated</span>}</td>
                  <td>{r.documentsRequiringUpdate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
