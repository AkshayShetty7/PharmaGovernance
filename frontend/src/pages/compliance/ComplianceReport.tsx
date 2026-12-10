import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ExternalLink, MinusCircle, Save, Trash2, XCircle } from "lucide-react";
import PageHeader from "../../components/PageHeader";
import LoadState from "../../components/LoadState";
import SaveNameDialog from "../../components/SaveNameDialog";
import { useToast } from "../../components/Toast";
import { Pill } from "../../components/Pill";
import { confirmDialog } from "../../components/ConfirmDialog";
import { useApi } from "../../api/useApi";
import { complianceApi, overallColor, POLICY_SHORT, type Finding, type FindingStatus, type Validation } from "../../api/compliance";
import { formatDateTime } from "../../utils/formatDate";
import "./compliance.css";

const statusColor: Record<FindingStatus, "green" | "amber" | "red" | "gray"> = {
  Met: "green",
  "Partially met": "amber",
  "Not met": "red",
  "Not assessable": "gray",
};

type Filter = "all" | FindingStatus | "unverified";

export default function ComplianceReport() {
  const { id = "" } = useParams();
  const v = useApi(() => complianceApi.get(id), [id]);
  return (
    <LoadState loading={v.loading && !v.data} error={v.error} onRetry={v.reload}>
      {v.data && <Report v={v.data} />}
    </LoadState>
  );
}

function Report({ v }: { v: Validation }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [saveOpen, setSaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [flash, setFlash] = useState<string | null>(null);
  const s = v.summary;
  const backTo = `/compliance?policy=${v.policy}`;

  const sourceIds = useMemo(() => new Set(v.sources.map((x) => x.id)), [v.sources]);
  const findings = v.findings.filter((f) =>
    filter === "all" ? true : filter === "unverified" ? !f.verified : f.status === filter,
  );

  const jump = (sid: string) => {
    const el = document.getElementById(`src-${sid}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(sid);
    setTimeout(() => setFlash(null), 1500);
  };

  /** Turns "[S3]" markers in AI text into clickable citation chips. */
  const withChips = (text: string): ReactNode =>
    text.split(/(\[S\d+\])/g).map((part, i) => {
      const m = part.match(/^\[(S\d+)\]$/);
      if (m && sourceIds.has(m[1]))
        return (
          <button key={i} className="cv-chip" onClick={() => jump(m[1])} title="Show source">
            {m[1]}
          </button>
        );
      return <Fragment key={i}>{part}</Fragment>;
    });

  const doSave = async (name: string, notes: string) => {
    setSaving(true);
    setSaveError(null);
    try {
      await complianceApi.save(v.id, name, notes);
      setSaveOpen(false);
      toast.success("Report saved", `Saved by ${name} — it's now in Records.`);
      navigate(`/compliance/records?saved=${v.id}`); // show it in Records
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const discard = async () => {
    const ok = await confirmDialog({
      title: "Discard this draft?",
      message: "The validation result will be deleted. Saved reports are never deleted.",
      confirmLabel: "Discard",
      danger: true,
    });
    if (!ok) return;
    await complianceApi.discard(v.id);
    toast.info("Draft discarded");
    navigate(backTo);
  };

  const counts: { label: string; value: number; filter: Filter; tone?: "red" | "green" }[] = [
    { label: "Met", value: s.met ?? 0, filter: "Met", tone: "green" },
    { label: "Partially met", value: s.partial ?? 0, filter: "Partially met" },
    { label: "Not met", value: s.notMet ?? 0, filter: "Not met", tone: "red" },
    { label: "Not assessable", value: s.notAssessable ?? 0, filter: "Not assessable" },
    { label: "Unverified", value: s.unverified ?? 0, filter: "unverified" },
  ];

  return (
    <div>
      <SaveNameDialog open={saveOpen} busy={saving} error={saveError} onCancel={() => setSaveOpen(false)} onSave={doSave} />
      <PageHeader
        breadcrumb={`Compliance Validation / Report · ${POLICY_SHORT[v.policy] ?? v.policy}`}
        title={`${v.productName} — compliance report`}
        subtitle={`Run on ${formatDateTime(v.createdAt)} against ${v.policy === "EU-MDR" ? "EU MDR (Regulation (EU) 2017/745)" : "US FDA requirements (21 CFR)"} — live data fetched ${formatDateTime(v.liveData.fetchedAt ?? v.createdAt)}.`}
        action={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn-secondary" onClick={() => navigate(backTo)}>
              Back to validation
            </button>
            {v.certificateId && (
              <button
                className="btn btn-secondary"
                onClick={() => navigate(`/certifications/${v.certificateId}/reassessment?run=${v.id}`)}
                title="This run was started as a renewal reassessment for a certificate"
              >
                Renewal reassessment view
              </button>
            )}
            <button className="btn btn-secondary" onClick={() => window.print()}>Print / PDF</button>
            {v.status === "Draft" && (
              <>
                <button className="btn btn-secondary" onClick={discard} title="Discard draft">
                  <Trash2 />
                </button>
                <button className="btn btn-primary" onClick={() => { setSaveError(null); setSaveOpen(true); }}>
                  <Save /> Save
                </button>
              </>
            )}
          </div>
        }
      />

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cv-banner">
          <Pill color={overallColor[v.overallStatus]}>{v.overallStatus}</Pill>
          <span style={{ fontSize: 13, color: "var(--ink-700)" }}>
            {POLICY_SHORT[v.policy] ?? v.policy} Class {s.deviceClass ?? "—"} <span style={{ color: "var(--ink-400)" }}>(from {s.classSource ?? "—"})</span>
          </span>
          <span style={{ fontSize: 13, color: "var(--ink-700)" }}>
            Required files: {(s.requiredFiles ?? 0) - (s.missingFiles ?? 0)} of {s.requiredFiles ?? 0} present
          </span>
          <span style={{ marginLeft: "auto", fontSize: 13 }}>
            {v.status === "Saved" ? (
              <Pill color="blue">Saved by {v.savedBy} · {formatDateTime(v.savedAt)}</Pill>
            ) : (
              <Pill color="gray">Draft — not saved yet</Pill>
            )}
          </span>
        </div>
        {v.notes && <div style={{ fontSize: 13, color: "var(--ink-700)", marginTop: 10 }}>Note: {v.notes}</div>}
        <div style={{ fontSize: 12, color: "var(--ink-400)", marginTop: 10 }}>{s.disclaimer}</div>
        {s.aiError && (
          <div className="alert-box" style={{ marginTop: 10 }}>
            <AlertTriangle /> AI content check failed: {s.aiError}. Rule and live-data checks are still shown.
          </div>
        )}
      </div>

      <div className="cv-tiles">
        {counts.map((c) => (
          <div className="stat-card" key={c.label} style={{ cursor: "pointer" }} onClick={() => setFilter(c.filter)}>
            <div className="stat-label">{c.label}</div>
            <div className={"stat-value" + (c.tone && c.value ? ` ${c.tone}` : "")}>{c.value}</div>
          </div>
        ))}
        <div className="stat-card">
          <div className="stat-label">Missing files</div>
          <div className={"stat-value" + (s.missingFiles ? " red" : "")}>{s.missingFiles ?? 0}</div>
        </div>
      </div>

      {v.liveData.intake && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-header">
            <div>
              <div className="card-title">Input received</div>
              <div style={{ fontSize: 12.5, color: "var(--ink-400)" }}>
                {v.liveData.intake.created
                  ? `New product created from your input: ${v.productName}`
                  : `Existing product used: ${v.productName}${v.liveData.intake.matchedBy ? ` (matched by ${v.liveData.intake.matchedBy})` : ""}`}
                {" · "}document types were assigned automatically — check them below.
              </div>
            </div>
          </div>
          {v.liveData.intake.documents.length > 0 && (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Document type</th>
                    <th>Typed by</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {v.liveData.intake.documents.map((d) => (
                    <tr key={d.fileName}>
                      <td style={{ wordBreak: "break-word" }}>{d.fileName}</td>
                      <td>{d.docType}</td>
                      <td>{d.typedBy === "ai" ? "AI" : d.typedBy === "file-name" ? "File name" : "Default"}</td>
                      <td>{d.status === "added" ? <Pill color="green">Added</Pill> : <Pill color="gray">Already on file</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title" style={{ marginBottom: 8 }}>Required documents</div>
        {v.checklist.map((item) => (
          <div className="cv-check-row" key={item.key}>
            {item.status === "present" ? (
              <CheckCircle2 size={18} style={{ color: "var(--green-600)" }} />
            ) : item.status === "missing" ? (
              <XCircle size={18} style={{ color: "var(--red-600)" }} />
            ) : (
              <MinusCircle size={18} style={{ color: "var(--ink-300)" }} />
            )}
            <div>
              <div className="label">{item.label}</div>
              <div className="basis">{item.basis}</div>
            </div>
            <div className="files">{item.files.length ? item.files.join(", ") : item.status === "missing" ? "Not present" : "—"}</div>
            <div className="status">
              {item.status === "present" ? <Pill color="green">Present</Pill> : item.status === "missing" ? <Pill color="red">Missing</Pill> : <Pill color="gray">Not required</Pill>}
            </div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title" style={{ marginBottom: 10 }}>Findings</div>
        <div className="cv-filter">
          {(["all", "Not met", "Partially met", "Not assessable", "Met", "unverified"] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? "active" : ""} onClick={() => setFilter(f)}>
              {f === "all" ? `All (${v.findings.length})` : f === "unverified" ? "Unverified" : f}
            </button>
          ))}
        </div>
        {findings.length === 0 && <p style={{ fontSize: 13, color: "var(--ink-500)" }}>No findings in this view.</p>}
        {findings.map((f) => (
          <FindingCard key={f.id} f={f} withChips={withChips} jump={jump} />
        ))}
      </div>

      {v.standards.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-title" style={{ marginBottom: 8 }}>Standards cited in the files</div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Standard</th>
                  <th>Cited</th>
                  <th>Reference edition</th>
                  <th>Result</th>
                  <th>Files</th>
                </tr>
              </thead>
              <tbody>
                {v.standards.map((st) => (
                  <tr key={st.standard}>
                    <td style={{ fontWeight: 600 }}>{st.standard}</td>
                    <td>{st.cited.join(", ")}</td>
                    <td>{st.expected}</td>
                    <td>{st.status === "outdated" ? <Pill color="amber">Outdated</Pill> : <Pill color="green">Current</Pill>}</td>
                    <td style={{ fontSize: 12 }}>{st.files.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 12, color: "var(--ink-400)", marginTop: 8 }}>Edition check only — standard text is not checked.</div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title" style={{ marginBottom: 4 }}>Sources (citations)</div>
        {v.sources.map((src) => (
          <div id={`src-${src.id}`} key={src.id} className={"cv-source" + (flash === src.id ? " flash" : "")}>
            <span className="cv-chip" style={{ cursor: "default" }}>{src.id}</span>{" "}
            <span style={{ fontWeight: 600, color: "var(--ink-900)" }}>{src.title}</span>{" "}
            <span style={{ color: "var(--ink-400)", fontSize: 12 }}>· {src.kind}</span>
            {src.url && (
              <a href={src.url} target="_blank" rel="noreferrer" style={{ marginLeft: 6, fontSize: 12 }}>
                Open <ExternalLink size={11} />
              </a>
            )}
            {src.excerpt && <div className="cv-source-excerpt">{src.excerpt}</div>}
          </div>
        ))}
      </div>

    </div>
  );
}

function FindingCard({ f, withChips, jump }: { f: Finding; withChips: (t: string) => ReactNode; jump: (id: string) => void }) {
  return (
    <div className="cv-finding">
      <div className="cv-finding-head">
        <div>
          <div className="cv-finding-title">{f.requirement}</div>
          <div className="cv-finding-cite">
            {f.area} · {f.citation}
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {!f.verified && <Pill color="purple">Unverified – needs RA review</Pill>}
          <Pill color={statusColor[f.status]}>{f.status}</Pill>
        </div>
      </div>
      <div className="cv-finding-body">{withChips(f.rationale)}</div>
      {f.requiredUpdate && <div className="cv-update"><strong>Required update:</strong> {f.requiredUpdate}</div>}
      {f.sourceIds.length > 0 && (
        <div style={{ marginTop: 8, fontSize: 12, color: "var(--ink-400)" }}>
          Sources:{" "}
          {f.sourceIds.map((sid) => (
            <button key={sid} className="cv-chip" onClick={() => jump(sid)}>
              {sid}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
