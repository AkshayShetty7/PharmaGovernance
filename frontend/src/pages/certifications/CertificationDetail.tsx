import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, Award, ClipboardCheck, Loader2, RefreshCw } from "lucide-react";
import PageHeader from "../../components/PageHeader";
import LoadState from "../../components/LoadState";
import { CertStatusPill, Pill, ReadinessPill } from "../../components/Pill";
import { useApi } from "../../api/useApi";
import { api } from "../../api/client";
import {
  CERT_GEOGRAPHIES,
  RENEWAL_PATHWAYS,
  certificationApi,
  type CertificationDetail as Detail,
} from "../../api/certifications";
import { overallColor, POLICY_SHORT } from "../../api/compliance";
import { formatDate, formatDateTime } from "../../utils/formatDate";
import { DaysCell } from "./CertificationTracking";
import "../compliance/compliance.css";
import "./certifications.css";
import Select from "../../components/Select";

export default function CertificationDetail() {
  const { id = "" } = useParams();
  const d = useApi(() => certificationApi.detail(id), [id]);
  return (
    <LoadState loading={d.loading && !d.data} error={d.error} onRetry={d.reload}>
      {d.data && <View d={d.data} reload={d.reload} />}
    </LoadState>
  );
}

function View({ d, reload }: { d: Detail; reload: () => void }) {
  const navigate = useNavigate();
  const c = d.certification;
  const t = d.thresholds;
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const reassessments = d.linkedRuns.filter((r) => r.purpose === "renewal-reassessment");

  const run = async () => {
    setRunning(true);
    setRunError(null);
    try {
      const r = await certificationApi.runReassessment(c.id);
      navigate(`/certifications/${c.id}/reassessment?run=${r.validationId}`);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Could not run the reassessment.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumb={`Reports / Certification Tracking / ${c.productName}`}
        title={`${c.certType} — ${c.geography}`}
        subtitle={`${c.productName}${c.productModel ? ` (${c.productModel})` : ""} · ${c.authority}`}
        action={
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-secondary" onClick={() => navigate("/reports?tab=certifications")}>
              Back to tracking
            </button>
            {reassessments.length > 0 && (
              <button className="btn btn-secondary" onClick={() => navigate(`/certifications/${c.id}/reassessment`)}>
                <ClipboardCheck /> View reassessment
              </button>
            )}
          </div>
        }
      />

      <div className="detail-grid">
        <div className="stack">
          <div className="card" style={{ marginBottom: 0 }}>
            <div className="product-overview-head">
              <div className="product-icon"><Award size={20} /></div>
              <div>
                <div className="card-title">{c.certType}</div>
                <div className="muted-note">{c.certNumber ?? "No number on record"}</div>
              </div>
            </div>
            <div className="kv-list">
              <Kv label="Geography" value={c.geography} />
              <Kv label="Regulatory authority" value={c.authority} />
              <Kv label="Certification date" value={formatDate(c.issuedOn)} />
              <Kv label="Expiry date" value={c.expiresOn ? formatDate(c.expiresOn) : "No expiry"} />
              <Kv label="Days remaining" value={<DaysCell days={c.daysRemaining} soon={t.expiringSoonDays} />} />
              <Kv label="Status" value={<CertStatusPill status={c.status} />} />
              <Kv label="Record status" value={c.recordStatus} />
              <Kv label="Renewal / recertification" value={c.renewalRequirement} />
            </div>
            {d.notes && <p className="muted-note" style={{ marginTop: 12 }}>{d.notes}</p>}
            <TrackingFields d={d} onSaved={reload} />
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <div className="card-title" style={{ marginBottom: 12 }}>Product</div>
            <div className="kv-list">
              <Kv label="Name" value={<Link to={`/products/${d.product.id}`}>{d.product.name}</Link>} />
              <Kv label="Model" value={d.product.model || "—"} />
              <Kv label="Version" value={d.product.version || "—"} />
              <Kv label="Product line" value={d.product.productLine || "—"} />
              <Kv label="Risk class" value={d.product.riskClass || "—"} />
              <Kv label="Markets" value={d.product.markets || "—"} />
              {d.product.fdaProductCode && <Kv label="FDA product code" value={d.product.fdaProductCode} />}
              {d.product.fdaSubmissionNumbers && <Kv label="510(k) / PMA" value={d.product.fdaSubmissionNumbers} />}
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="card" style={{ marginBottom: 0 }}>
            <div className="card-header">
              <div className="card-title">Renewal / Recertification</div>
              <ReadinessPill readiness={c.readiness} />
            </div>
            <div className="kv-list" style={{ marginBottom: 12 }}>
              <Kv label="Required pathway" value={c.renewalRequirement} />
              <Kv label="Next required action" value={c.nextAction} />
              <Kv label="Validation policy" value={c.policy ? POLICY_SHORT[c.policy] : "Not supported"} />
            </div>
            {c.reassessmentSupported ? (
              <>
                <p className="muted-note" style={{ marginBottom: 10 }}>
                  Renewal reassessment runs the existing Compliance Validation ({c.policy && POLICY_SHORT[c.policy]}) on all
                  documents on file for this product, against the requirements fetched now, and compares the result with the
                  previous run.
                </p>
                <button className="btn btn-primary" onClick={run} disabled={running}>
                  {running ? <Loader2 style={{ animation: "spin 1s linear infinite" }} /> : <RefreshCw />}
                  {running ? "Running Compliance Validation… (can take a minute)" : "Run renewal reassessment"}
                </button>
                <style>{"@keyframes spin{to{transform:rotate(360deg)}}"}</style>
                {runError && (
                  <div className="alert-box"><AlertTriangle /><span>{runError}</span></div>
                )}
              </>
            ) : (
              <div className="alert-box" style={{ marginBottom: 0 }}>
                <AlertTriangle />
                <span>
                  Document reassessment isn't available for this certificate ({c.certType}, {c.geography}): Compliance Validation currently checks US FDA and
                  EU MDR requirements only. Tracking and renewal dates still apply.
                </span>
              </div>
            )}
            {reassessments.length > 0 && (
              <>
                <div className="ct-section-title">Reassessment runs</div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>Run on</th><th>Result</th><th>Status</th><th /></tr>
                    </thead>
                    <tbody>
                      {reassessments.map((r) => (
                        <tr key={r.id} className="clickable" onClick={() => navigate(`/certifications/${c.id}/reassessment?run=${r.id}`)}>
                          <td>{formatDateTime(r.createdAt)}</td>
                          <td><Pill color={overallColor[r.overallStatus]}>{r.overallStatus}</Pill></td>
                          <td>{r.status === "Saved" ? `Saved by ${r.savedBy}` : "Draft"}</td>
                          <td className="muted-note">View →</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <div className="card-header">
              <div className="card-title">Compliance Validation result</div>
              {c.policy && (
                <span className="btn-ghost" style={{ cursor: "pointer" }} onClick={() => navigate(`/compliance?policy=${c.policy}`)}>
                  Open Compliance Validation →
                </span>
              )}
            </div>
            {!c.policy ? (
              <p className="muted-note">Not available for this geography.</p>
            ) : c.latestValidation ? (
              <div className="kv-list">
                <Kv label="Latest run" value={formatDateTime(c.latestValidation.createdAt)} />
                <Kv label="Result" value={<Pill color={overallColor[c.latestValidation.overallStatus]}>{c.latestValidation.overallStatus}</Pill>} />
                <Kv label="Documents requiring update" value={c.latestValidation.documentsRequiringUpdate} />
                <Kv label="Missing documents" value={c.latestValidation.missingDocuments} />
                <Kv
                  label="Report"
                  value={<Link to={`/compliance/validations/${c.latestValidation.id}`}>Open full report</Link>}
                />
              </div>
            ) : (
              <p className="muted-note">
                No {POLICY_SHORT[c.policy]} validation has been run for this product yet. Run one from Compliance Validation or
                start a renewal reassessment above.
              </p>
            )}
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <div className="card-title" style={{ marginBottom: 12 }}>Existing documents ({d.documents.length})</div>
            {d.documents.length === 0 ? (
              <p className="muted-note">No documents on file. Upload them on the product page.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>File</th><th>Type</th><th>Added</th></tr></thead>
                  <tbody>
                    {d.documents.map((doc) => (
                      <tr key={doc.id}>
                        <td>{doc.fileName}</td>
                        <td>{doc.docType}</td>
                        <td>{formatDate(doc.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <div className="card-title" style={{ marginBottom: 12 }}>Certification history — {c.geography}</div>
            {d.history.length === 0 ? (
              <p className="muted-note">No other certificates on record for this product in {c.geography}.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Certification</th><th>Number</th><th>Authority</th><th>Certified</th><th>Expiry</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {d.history.map((h) => (
                      <tr key={h.id} className="clickable" onClick={() => navigate(`/certifications/${h.id}`)}>
                        <td>{h.certType}</td>
                        <td className="mono">{h.certNumber ?? "—"}</td>
                        <td>{h.authority ?? "—"}</td>
                        <td>{formatDate(h.issuedOn)}</td>
                        <td>{h.expiresOn ? formatDate(h.expiresOn) : "No expiry"}</td>
                        <td><CertStatusPill status={h.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Kv({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="kv-row">
      <span className="kv-label">{label}</span>
      <span className="kv-value">{value}</span>
    </div>
  );
}

/** Lets Regulatory Affairs set the geography and renewal pathway on the certificate record. */
function TrackingFields({ d, onSaved }: { d: Detail; onSaved: () => void }) {
  const c = d.certification;
  const [open, setOpen] = useState(false);
  const [countryCode, setCountry] = useState(c.countryCode);
  const [pathway, setPathway] = useState(c.renewalPathway ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open)
    return (
      <span className="btn-ghost" style={{ cursor: "pointer", display: "inline-block", marginTop: 12 }} onClick={() => setOpen(true)}>
        Edit geography / pathway
      </span>
    );
  return (
    <div style={{ borderTop: "1px solid var(--ink-100)", marginTop: 12, paddingTop: 12 }}>
      <div className="field">
        <div className="field-label">Geography</div>
        <Select value={countryCode} onChange={(e) => setCountry(e.target.value)}>
          {CERT_GEOGRAPHIES.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
        </Select>
      </div>
      <div className="field">
        <div className="field-label">Renewal / recertification pathway</div>
        <Select value={pathway} onChange={(e) => setPathway(e.target.value)}>
          <option value="">Not set</option>
          {RENEWAL_PATHWAYS.map((p) => <option key={p}>{p}</option>)}
        </Select>
      </div>
      {error && <div className="alert-box"><AlertTriangle /><span>{error}</span></div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await api.updateCertificate(d.product.id, c.id, { countryCode, renewalPathway: pathway || null });
              setOpen(false);
              onSaved();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not save.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
