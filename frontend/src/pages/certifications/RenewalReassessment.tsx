import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, ChevronDown, ChevronRight, FileText } from "lucide-react";
import PageHeader from "../../components/PageHeader";
import LoadState from "../../components/LoadState";
import { CertStatusPill, Pill, ReadinessPill } from "../../components/Pill";
import { useApi } from "../../api/useApi";
import {
  certificationApi,
  type AnalysisFinding,
  type DocumentUpdate,
  type Reassessment,
  type RequirementChange,
} from "../../api/certifications";
import { overallColor, POLICY_SHORT } from "../../api/compliance";
import { formatDate, formatDateTime } from "../../utils/formatDate";
import { DaysCell } from "./CertificationTracking";
import "../compliance/compliance.css";
import "./certifications.css";

const findingColor: Record<string, "green" | "amber" | "red" | "gray"> = {
  Met: "green",
  "Partially met": "amber",
  "Not met": "red",
  "Not assessable": "gray",
  "On file": "green",
  Missing: "red",
};
const changeColor: Record<RequirementChange, "gray" | "amber" | "blue" | "purple"> = {
  unchanged: "gray",
  changed: "amber",
  new: "blue",
  removed: "purple",
};
const BASIS: Record<string, string> = {
  "linked-to-certificate": "earlier run for this certificate",
  "latest-saved": "latest saved validation before this run",
  "latest-run": "latest validation run before this run",
};

/** Renewal / recertification reassessment: the Compliance Validation result read for renewal. */
export default function RenewalReassessment() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const run = params.get("run");
  const r = useApi(() => certificationApi.reassessment(id, run), [id, run]);
  return (
    <LoadState loading={r.loading && !r.data} error={r.error} onRetry={r.reload}>
      {r.data && <View r={r.data} />}
    </LoadState>
  );
}

function View({ r }: { r: Reassessment }) {
  const navigate = useNavigate();
  const c = r.certification;
  const [tab, setTab] = useState<"nonCompliant" | "partiallyCompliant" | "notAssessable" | "compliant">("nonCompliant");
  const [change, setChange] = useState<"" | RequirementChange>("");

  const header = (
    <PageHeader
      breadcrumb={`Reports / Certification Tracking / ${c.productName} / Renewal reassessment`}
      title={`Renewal reassessment — ${c.certType}, ${c.geography}`}
      subtitle="Existing documents checked by Compliance Validation against the regulatory requirements applicable now."
      action={
        <button className="btn btn-secondary" onClick={() => navigate(`/certifications/${c.id}`)}>
          Back to certification
        </button>
      }
    />
  );

  if (!r.validation || !r.analysis)
    return (
      <div>
        {header}
        <div className="card">
          <p style={{ fontSize: 13, color: "var(--ink-500)" }}>
            No renewal reassessment has been run for this certificate yet.{" "}
            <Link to={`/certifications/${c.id}`}>Run it from the certification page.</Link>
          </p>
        </div>
      </div>
    );

  const v = r.validation;
  const a = r.analysis;
  const lists: Record<typeof tab, AnalysisFinding[]> = {
    nonCompliant: a.nonCompliant,
    partiallyCompliant: a.partiallyCompliant,
    notAssessable: a.notAssessable,
    compliant: a.compliant,
  };
  const diffItems = (r.comparison?.items ?? []).filter((i) => !change || i.change === change);

  return (
    <div>
      {header}

      <div className="card">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center", fontSize: 13 }}>
          <span><strong>{c.productName}</strong> · {c.geography} · {c.authority}</span>
          <span>Expiry: <strong>{c.expiresOn ? formatDate(c.expiresOn) : "No expiry"}</strong> (<DaysCell days={c.daysRemaining} soon={r.thresholds.expiringSoonDays} />)</span>
          <CertStatusPill status={c.status} />
          <span>Pathway: <strong>{c.renewalRequirement}</strong></span>
          <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
            Readiness: <ReadinessPill readiness={c.readiness} />
          </span>
        </div>
        <div className="muted-note" style={{ marginTop: 10 }}>
          Run {formatDateTime(v.createdAt)} · {POLICY_SHORT[v.policy]} · class {v.deviceClass ?? "—"} · {v.status} ·{" "}
          <Link to={`/compliance/validations/${v.id}`}>Open full Compliance Validation report (sources, save)</Link>
          {r.runs.length > 1 && (
            <>
              {" "}· Other runs:{" "}
              {r.runs
                .filter((x) => x.id !== v.id && x.purpose === "renewal-reassessment")
                .map((x) => (
                  <Link key={x.id} to={`/certifications/${c.id}/reassessment?run=${x.id}`} style={{ marginRight: 8 }}>
                    {formatDate(x.createdAt)}
                  </Link>
                ))}
            </>
          )}
        </div>
      </div>

      <div className="stat-grid six">
        <Stat label="Requirements evaluated" value={a.counts.requirementsEvaluated} sub={<Pill color={overallColor[v.overallStatus]}>{v.overallStatus}</Pill>} />
        <Stat label="Compliant" value={a.counts.met} tone="green" sub="Met" />
        <Stat label="Partially compliant" value={a.counts.partial} tone="amber" sub="Partially met" />
        <Stat label="Non-compliant" value={a.counts.notMet} tone="red" sub="Not met" />
        <Stat label="Documents to update" value={a.documentsRequiringUpdate.length} sub={`${a.missingDocuments.length} missing document(s)`} />
        <Stat label="Not assessable" value={a.counts.notAssessable} sub="Needs RA review" />
      </div>

      <div className="card">
        <div className="card-title" style={{ marginBottom: 8 }}>Recommended next actions</div>
        <ul className="ct-list">
          {a.recommendedActions.map((x, i) => <li key={i}>{x}</li>)}
        </ul>
        <p className="muted-note" style={{ marginTop: 8 }}>
          Derived from the Compliance Validation findings. AI-assisted first check — Regulatory Affairs must review before any
          renewal decision.
        </p>
      </div>

      <div className="ct-two-col">
        <div className="card" style={{ marginBottom: 0 }}>
          <div className="card-title" style={{ marginBottom: 10 }}>Documents requiring updates ({a.documentsRequiringUpdate.length})</div>
          {a.documentsRequiringUpdate.length === 0 ? (
            <p className="muted-note">No gap points to a specific uploaded document.</p>
          ) : (
            a.documentsRequiringUpdate.map((doc) => <DocBlock key={doc.fileName} doc={doc} />)
          )}
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <div className="card-title" style={{ marginBottom: 10 }}>Missing information / documents</div>
          {a.missingDocuments.length === 0 ? (
            <p className="muted-note">All required documents were found.</p>
          ) : (
            <table className="data-table">
              <thead><tr><th>Required document</th><th>Basis</th></tr></thead>
              <tbody>
                {a.missingDocuments.map((m) => (
                  <tr key={m.key}><td>{m.label}</td><td className="muted-note">{m.basis}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          {a.gapsWithoutDocument.length > 0 && (
            <>
              <div className="ct-section-title">Gaps not tied to a document ({a.gapsWithoutDocument.length})</div>
              <ul className="ct-list">
                {a.gapsWithoutDocument.map((f) => (
                  <li key={f.id}>
                    <strong>{f.requirement}</strong> ({f.citation}) — {f.requiredUpdate || f.rationale}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-title" style={{ marginBottom: 10 }}>Requirements</div>
        <div className="cv-filter">
          <button className={tab === "nonCompliant" ? "active" : ""} onClick={() => setTab("nonCompliant")}>Non-compliant ({a.nonCompliant.length})</button>
          <button className={tab === "partiallyCompliant" ? "active" : ""} onClick={() => setTab("partiallyCompliant")}>Partially compliant ({a.partiallyCompliant.length})</button>
          <button className={tab === "notAssessable" ? "active" : ""} onClick={() => setTab("notAssessable")}>Not assessable ({a.notAssessable.length})</button>
          <button className={tab === "compliant" ? "active" : ""} onClick={() => setTab("compliant")}>Compliant ({a.compliant.length})</button>
        </div>
        {lists[tab].length === 0 ? (
          <p className="muted-note">None.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Requirement</th><th>Regulatory reference</th><th>Status</th><th>Finding</th><th>Required update</th></tr>
              </thead>
              <tbody>
                {lists[tab].map((f) => (
                  <tr key={f.id}>
                    <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{f.requirement}</td>
                    <td className="muted-note">{f.citation}</td>
                    <td><Pill color={findingColor[f.status] ?? "gray"}>{f.status}</Pill></td>
                    <td style={{ fontSize: 12.5 }}>{f.rationale.replace(/\[S\d+\]/g, "").trim()}</td>
                    <td style={{ fontSize: 12.5 }}>{f.requiredUpdate || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Previous certification vs current renewal requirements</div>
            <div className="muted-note">
              Compares the regulation text and required-document list stored with each Compliance Validation run.
            </div>
          </div>
        </div>
        {!r.baseline || !r.comparison ? (
          <p className="muted-note">
            No earlier {POLICY_SHORT[v.policy]} validation exists for this product before this run, so there is nothing to
            compare against. Future reassessments will be compared with this run.
          </p>
        ) : (
          <>
            <p style={{ fontSize: 13, marginBottom: 10 }}>
              Baseline: <Link to={`/compliance/validations/${r.baseline.id}`}>{BASIS[r.baseline.basis]}</Link> —{" "}
              {formatDateTime(r.baseline.createdAt)} (regulations fetched {formatDate(r.baseline.regulationAsOf)}) vs current run
              (fetched {formatDate(v.regulationAsOf)}).
            </p>
            {(r.comparison.fetchWarnings.length > 0 || r.comparison.profileChanged) && (
              <div className="alert-box">
                <AlertTriangle />
                <span>
                  {r.comparison.profileChanged && "The device profile or class differs between the two runs, so some differences may come from that. "}
                  {r.comparison.fetchWarnings.length > 0 &&
                    `Some regulation sections could not be fetched in one of the runs, so "new" / "no longer applies" may reflect a failed lookup: ${r.comparison.fetchWarnings.join("; ")}`}
                </span>
              </div>
            )}
            <div className="cv-filter">
              <button className={change === "" ? "active" : ""} onClick={() => setChange("")}>All ({r.comparison.items.length})</button>
              <button className={change === "changed" ? "active" : ""} onClick={() => setChange("changed")}>Changed ({r.comparison.counts.changed})</button>
              <button className={change === "new" ? "active" : ""} onClick={() => setChange("new")}>New ({r.comparison.counts.new})</button>
              <button className={change === "removed" ? "active" : ""} onClick={() => setChange("removed")}>No longer applies ({r.comparison.counts.removed})</button>
              <button className={change === "unchanged" ? "active" : ""} onClick={() => setChange("unchanged")}>Unchanged ({r.comparison.counts.unchanged})</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Requirement</th><th>Kind</th><th>Change</th><th>Current status</th><th>Affected documents</th><th>Required update</th></tr>
                </thead>
                <tbody>
                  {diffItems.map((i) => (
                    <tr key={`${i.kind}:${i.key}`}>
                      <td style={{ fontWeight: 600, color: "var(--ink-900)" }}>{i.title}</td>
                      <td className="muted-note">{i.kind === "regulation" ? "Regulation text" : "Required document"}</td>
                      <td><Pill color={changeColor[i.change]}>{i.change === "removed" ? "No longer applies" : i.change[0].toUpperCase() + i.change.slice(1)}</Pill></td>
                      <td>{i.findingStatus ? <Pill color={findingColor[i.findingStatus] ?? "gray"}>{i.findingStatus}</Pill> : "—"}</td>
                      <td style={{ fontSize: 12.5 }}>{i.documents.length ? i.documents.join(", ") : "—"}</td>
                      <td style={{ fontSize: 12.5 }}>{i.requiredUpdate || "—"}</td>
                    </tr>
                  ))}
                  {diffItems.length === 0 && (
                    <tr><td colSpan={6} className="muted-note">None.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: number; sub: ReactNode; tone?: "green" | "red" | "amber" }) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>
      <div className={"stat-value" + (tone ? ` ${tone}` : "")}>{value}</div>
      <div className="stat-delta">{sub}</div>
    </div>
  );
}

function DocBlock({ doc }: { doc: DocumentUpdate }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ct-doc">
      <div className="ct-doc-head" onClick={() => setOpen((o) => !o)}>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          <FileText size={15} /> {doc.fileName}
          {doc.docType && <span className="muted-note">({doc.docType})</span>}
        </span>
        <Pill color="red">{doc.items.length} section{doc.items.length === 1 ? "" : "s"} to update</Pill>
      </div>
      {open && (
        <div className="ct-doc-body">
          {doc.items.map((i) => (
            <div key={i.findingId} style={{ marginBottom: 10, fontSize: 12.5 }}>
              <div>
                <strong>{i.requirement}</strong> <span className="muted-note">({i.citation})</span>{" "}
                <Pill color={findingColor[i.status] ?? "gray"}>{i.status}</Pill>
              </div>
              {i.requiredUpdate && <div style={{ marginTop: 2 }}>Update: {i.requiredUpdate}</div>}
              {i.excerpt && <div className="ct-excerpt">{i.excerpt}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
