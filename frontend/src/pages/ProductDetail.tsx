import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertTriangle, FileText, Trash2, UploadCloud, Check } from "lucide-react";
import PageHeader from "../components/PageHeader";
import LoadState from "../components/LoadState";
import { Pill } from "../components/Pill";
import { api, type ProductDossier } from "../api/client";
import { useApi } from "../api/useApi";
import { confirmDialog } from "../components/ConfirmDialog";
import SharedContentCard from "../components/SharedContentCard";
import { CERT_GEOGRAPHIES, RENEWAL_PATHWAYS } from "../api/certifications";
import Select from "../components/Select";

const DOC_TYPES = [
  "Technical file",
  "Design specification",
  "Risk management file",
  "Verification & validation report",
  "Clinical evaluation",
  "Instructions for use (IFU)",
  "Labeling",
  "Other",
];
const CERT_TYPES = [
  "EU MDR CE certificate",
  "EU Declaration of Conformity",
  "ISO 13485 certificate",
  "FDA 510(k) clearance",
  "FDA PMA approval",
  "Test / certification report",
  "Other",
];
const BOM_SHOWN = 50;

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await fn();
      setDone(success);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, done, run };
}

function Feedback({ error, done }: { error: string | null; done: string | null }) {
  if (error)
    return (
      <div className="alert-box">
        <AlertTriangle />
        {error}
      </div>
    );
  if (done) return <div style={{ fontSize: 13, color: "var(--green-600)", margin: "10px 0" }}><Check size={14} /> {done}</div>;
  return null;
}

export default function ProductDetail() {
  const { id = "" } = useParams();
  const dossier = useApi(() => api.getDossier(id), [id]);

  return (
    <div>
      <PageHeader
        breadcrumb="Devices / Dossier"
        title={dossier.data?.product.name ?? "Device"}
        subtitle="Everything the AI uses about this device when it assesses a change."
      />
      <LoadState loading={dossier.loading && !dossier.data} error={dossier.error} onRetry={dossier.reload}>
        {dossier.data && <DossierView id={id} data={dossier.data} reload={dossier.reload} />}
      </LoadState>
    </div>
  );
}

function DossierView({ id, data, reload }: { id: string; data: ProductDossier; reload: () => void }) {
  return (
    <>
      <IdentifiersCard id={id} data={data} onSaved={reload} />
      <BomCard id={id} data={data} onChanged={reload} />
      <CertificatesCard id={id} data={data} onChanged={reload} />
      <DocumentsCard id={id} data={data} onChanged={reload} />
      <SharedContentCard productId={id} />
      <div className="card" style={{ fontSize: 12.5, color: "var(--ink-500)" }}>
        <strong>Live connections:</strong> BOM from PLM and EU certificates from EUDAMED aren't connected yet — both
        need the client's system access (PLM credentials; EUDAMED machine-to-machine access requested by their
        registered EU actor). Until then, keep this dossier up to date by upload.
      </div>
    </>
  );
}

// ---------------- Identifiers ----------------

function IdentifiersCard({ id, data, onSaved }: { id: string; data: ProductDossier; onSaved: () => void }) {
  const p = data.product;
  const [form, setForm] = useState({
    model: p.model ?? "",
    version: p.version ?? "",
    productLine: p.productLine ?? "",
    riskClass: p.riskClass ?? "",
    markets: p.markets ?? "",
    fdaProductCode: p.fdaProductCode ?? "",
    fdaSubmissionNumbers: p.fdaSubmissionNumbers ?? "",
    udiDi: p.udiDi ?? "",
    currentSpec: p.currentSpec ?? "",
    currentClassification: p.currentClassification ?? "",
  });
  const action = useAction();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const field = (k: keyof typeof form, label: string, placeholder = "") => (
    <div className="field">
      <div className="field-label">{label}</div>
      <input type="text" value={form[k]} placeholder={placeholder} onChange={set(k)} />
    </div>
  );

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="form-section-title">Product & Regulatory Identifiers</div>
      <div className="field-2col">{field("model", "Model")}{field("version", "Version")}</div>
      <div className="field-2col">{field("productLine", "Product Line")}{field("riskClass", "Risk Class", "e.g. Class II")}</div>
      <div className="field-2col">{field("markets", "Markets", "e.g. US, EU")}{field("udiDi", "UDI-DI / Basic UDI-DI")}</div>
      <div className="field-2col">
        {field("fdaProductCode", "FDA Product Code", "3 letters, e.g. DSA")}
        {field("fdaSubmissionNumbers", "FDA 510(k) / PMA numbers", "e.g. K123456, P030047")}
      </div>
      <div style={{ fontSize: 12, color: "var(--ink-400)", marginTop: -6, marginBottom: 12 }}>
        With these filled in, the analysis pulls the exact FDA classification, 510(k), PMA and listing records from
        openFDA instead of searching by product name.
      </div>
      <div className="field">
        <div className="field-label">Specifications</div>
        <textarea value={form.currentSpec} onChange={set("currentSpec")} maxLength={20000} />
      </div>
      <div className="field">
        <div className="field-label">Current Classification</div>
        <input type="text" value={form.currentClassification} onChange={set("currentClassification")} />
      </div>
      <Feedback error={action.error} done={action.done} />
      <div className="form-footer" style={{ marginTop: 0 }}>
        <button
          className="btn btn-primary"
          disabled={action.busy}
          onClick={() => action.run(async () => { await api.updateProduct(id, form); onSaved(); }, "Saved.")}
        >
          {action.busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

// ---------------- BOM ----------------

function BomCard({ id, data, onChanged }: { id: string; data: ProductDossier; onChanged: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const action = useAction();
  const [showAll, setShowAll] = useState(false);
  const bom = data.bom;
  const rows = showAll ? bom : bom.slice(0, BOM_SHOWN);

  const upload = (file: File) =>
    action.run(async () => {
      const r = await api.uploadBom(id, file);
      onChanged();
      return r;
    }, `BOM imported from ${file.name}.`);

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-header">
        <div>
          <div className="card-title">Bill of Materials</div>
          <div style={{ fontSize: 12.5, color: "var(--ink-400)" }}>
            {bom.length
              ? `${bom.length} lines · from ${bom[0].sourceFile} · imported ${new Date(bom[0].importedAt).toLocaleDateString()}`
              : "No BOM on file. Upload an .xlsx or .csv export from your PLM/ERP."}
          </div>
        </div>
        <button className="btn btn-secondary" disabled={action.busy} onClick={() => input.current?.click()}>
          <UploadCloud /> {action.busy ? "Importing…" : bom.length ? "Replace BOM" : "Upload BOM"}
        </button>
        <input
          ref={input}
          type="file"
          hidden
          accept=".xlsx,.csv"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
      </div>
      <div style={{ fontSize: 12, color: "var(--ink-400)", marginBottom: 8 }}>
        Recognised columns include Part Number, Description, Manufacturer, Supplier, Material, Qty, UoM, RoHS, REACH.
        Other columns are kept too. Uploading replaces the current BOM.
      </div>
      <Feedback error={action.error} done={action.done} />
      {bom.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Part Number</th>
                <th>Description</th>
                <th>Manufacturer</th>
                <th>Supplier</th>
                <th>Material</th>
                <th>Qty</th>
                <th>RoHS</th>
                <th>REACH</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td>{b.lineNo}</td>
                  <td className="mono">{b.partNumber ?? "—"}</td>
                  <td>{b.description ?? "—"}</td>
                  <td>{b.manufacturer ?? "—"}</td>
                  <td>{b.supplier ?? "—"}</td>
                  <td>{b.material ?? "—"}</td>
                  <td>{[b.quantity, b.unit].filter(Boolean).join(" ") || "—"}</td>
                  <td>{b.rohs ?? "—"}</td>
                  <td>{b.reach ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {bom.length > BOM_SHOWN && (
            <span className="btn-ghost" style={{ cursor: "pointer" }} onClick={() => setShowAll((s) => !s)}>
              {showAll ? "Show fewer" : `Show all ${bom.length} lines`}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- Certificates ----------------

const EMPTY_CERT = { certType: CERT_TYPES[0], countryCode: "", renewalPathway: "", authority: "", certNumber: "", issuedOn: "", expiresOn: "", status: "Active", notes: "" };

function CertificatesCard({ id, data, onChanged }: { id: string; data: ProductDossier; onChanged: () => void }) {
  const [form, setForm] = useState(EMPTY_CERT);
  const [file, setFile] = useState<File | null>(null);
  const [adding, setAdding] = useState(false);
  const action = useAction();
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (action.done) {
      setForm(EMPTY_CERT);
      setFile(null);
      setAdding(false);
    }
  }, [action.done]);

  const expiryPill = (expiresOn: string | null, status: string) => {
    if (status !== "Active") return <Pill color="red">{status}</Pill>;
    if (!expiresOn) return <Pill color="gray">No expiry</Pill>;
    if (expiresOn < today) return <Pill color="red">Expired</Pill>;
    if (expiresOn < soon) return <Pill color="amber">Expires soon</Pill>;
    return <Pill color="green">Valid</Pill>;
  };

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-header">
        <div>
          <div className="card-title">Certificates & Approvals</div>
          <div style={{ fontSize: 12.5, color: "var(--ink-400)" }}>
            CE / notified-body certificates, ISO 13485, FDA clearances, test certificates.
          </div>
        </div>
        {!adding && (
          <button className="btn btn-secondary" onClick={() => setAdding(true)}>Add certificate</button>
        )}
      </div>

      {adding && (
        <div style={{ borderTop: "1px solid var(--ink-100)", paddingTop: 12, marginBottom: 12 }}>
          <div className="field-2col">
            <div className="field">
              <div className="field-label">Type <span className="req">*</span></div>
              <Select value={form.certType} onChange={set("certType")}>
                {CERT_TYPES.map((t) => <option key={t}>{t}</option>)}
              </Select>
            </div>
            <div className="field">
              <div className="field-label">Issuer / Notified Body / Authority</div>
              <input type="text" value={form.authority} onChange={set("authority")} placeholder="e.g. TÜV SÜD (0123)" />
            </div>
          </div>
          <div className="field-2col">
            <div className="field">
              <div className="field-label">Geography</div>
              <Select value={form.countryCode} onChange={set("countryCode")}>
                <option value="">From type (FDA → US, EU → EU, ISO 13485 → Global; others not tracked)</option>
                {CERT_GEOGRAPHIES.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
              </Select>
            </div>
            <div className="field">
              <div className="field-label">Renewal / recertification pathway</div>
              <Select value={form.renewalPathway} onChange={set("renewalPathway")}>
                <option value="">Not set</option>
                {RENEWAL_PATHWAYS.map((s) => <option key={s}>{s}</option>)}
              </Select>
            </div>
          </div>
          <div className="field-2col">
            <div className="field">
              <div className="field-label">Certificate / Submission Number</div>
              <input type="text" value={form.certNumber} onChange={set("certNumber")} />
            </div>
            <div className="field">
              <div className="field-label">Status</div>
              <Select value={form.status} onChange={set("status")}>
                {["Active", "Expired", "Suspended", "Withdrawn"].map((s) => <option key={s}>{s}</option>)}
              </Select>
            </div>
          </div>
          <div className="field-2col">
            <div className="field">
              <div className="field-label">Issued On</div>
              <input type="date" value={form.issuedOn} onChange={set("issuedOn")} />
            </div>
            <div className="field">
              <div className="field-label">Expires On</div>
              <input type="date" value={form.expiresOn} onChange={set("expiresOn")} />
            </div>
          </div>
          <div className="field">
            <div className="field-label">Notes (scope, covered models, conditions)</div>
            <input type="text" value={form.notes} onChange={set("notes")} />
          </div>
          <div className="field">
            <div className="field-label">Certificate file (optional — PDF, DOCX)</div>
            <input type="file" accept=".pdf,.docx,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <Feedback error={action.error} done={null} />
          <div className="form-footer" style={{ marginTop: 0 }}>
            <button className="btn btn-secondary" onClick={() => setAdding(false)} disabled={action.busy}>Cancel</button>
            <button
              className="btn btn-primary"
              disabled={action.busy || !form.certType}
              onClick={() => action.run(async () => { await api.addCertificate(id, form, file); onChanged(); }, "Certificate added.")}
            >
              {action.busy ? "Saving…" : "Save certificate"}
            </button>
          </div>
        </div>
      )}

      {!adding && <Feedback error={action.error} done={action.done} />}

      {data.certificates.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--ink-500)" }}>No certificates on file.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Geography</th>
                <th>Number</th>
                <th>Issuer</th>
                <th>Issued</th>
                <th>Expires</th>
                <th>Status</th>
                <th>File</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.certificates.map((c) => (
                <tr key={c.id} title={c.notes ?? undefined}>
                  <td>{c.certType}</td>
                  <td>
                    {c.countryCode ? (
                      <Link to={`/certifications/${c.id}`} title="Open in Certification Tracking">
                        {CERT_GEOGRAPHIES.find((g) => g.code === c.countryCode)?.name ?? c.countryCode}
                      </Link>
                    ) : (
                      <span style={{ color: "var(--ink-400)" }}>Not tracked</span>
                    )}
                  </td>
                  <td className="mono">{c.certNumber ?? "—"}</td>
                  <td>{c.authority ?? "—"}</td>
                  <td>{c.issuedOn ?? "—"}</td>
                  <td>{c.expiresOn ?? "—"}</td>
                  <td>{expiryPill(c.expiresOn, c.status)}</td>
                  <td>{c.fileName ?? "—"}</td>
                  <td>
                    <Trash2
                      size={15}
                      style={{ cursor: "pointer", color: "var(--ink-400)" }}
                      aria-label="Delete certificate"
                      onClick={async () => {
                        const ok = await confirmDialog({
                          title: `Delete ${c.certType}${c.certNumber ? ` ${c.certNumber}` : ""}?`,
                          confirmLabel: "Delete",
                          danger: true,
                        });
                        if (ok) action.run(async () => { await api.deleteCertificate(id, c.id); onChanged(); }, "Certificate deleted.");
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------- Technical documentation ----------------

function DocumentsCard({ id, data, onChanged }: { id: string; data: ProductDossier; onChanged: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [docType, setDocType] = useState(DOC_TYPES[0]);
  const action = useAction();

  const upload = (files: File[]) =>
    action.run(async () => {
      await api.uploadProductDocuments(id, docType, files);
      onChanged();
    }, `${files.length} document${files.length === 1 ? "" : "s"} added and indexed.`);

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-header">
        <div>
          <div className="card-title">Technical Documentation</div>
          <div style={{ fontSize: 12.5, color: "var(--ink-400)" }}>
            Indexed for search — each analysis pulls the passages most relevant to the proposed change.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Select value={docType} onChange={(e) => setDocType(e.target.value)} style={{ width: 220 }}>
            {DOC_TYPES.map((t) => <option key={t}>{t}</option>)}
          </Select>
          <button className="btn btn-secondary" disabled={action.busy} onClick={() => input.current?.click()}>
            <UploadCloud /> {action.busy ? "Indexing…" : "Upload"}
          </button>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".pdf,.doc,.docx,.rtf,.odt,.pptx,.xlsx,.csv,.txt,.md"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []).slice(0, 5);
            if (files.length) upload(files);
            e.target.value = "";
          }}
        />
      </div>
      <div style={{ fontSize: 12, color: "var(--ink-400)", marginBottom: 8 }}>
        PDF, DOC, DOCX, RTF, ODT, PPTX, XLSX, CSV, TXT · up to 5 files at a time · 25 MB each. Large files take a minute to index.
      </div>
      <Feedback error={action.error} done={action.done} />
      {data.documents.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--ink-500)" }}>No technical documentation on file.</p>
      ) : (
        <div className="file-list">
          {data.documents.map((d) => (
            <div className="file-item" key={d.id}>
              <div className="file-icon" style={{ background: "var(--brand-light)", color: "var(--brand)" }}>
                <FileText />
              </div>
              <span className="file-name" title={d.textTruncated ? "Very long file — only the first part was indexed" : undefined}>
                {d.fileName}
                <span style={{ color: "var(--ink-400)", fontWeight: 400 }}> · {d.docType} · {d.chunkCount} passages{d.textTruncated ? " · partly indexed" : ""}</span>
              </span>
              <span className="file-size">{formatSize(d.sizeBytes)}</span>
              <Trash2
                size={15}
                className="file-remove"
                aria-label="Delete document"
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: `Delete ${d.fileName}?`,
                    message: "It will no longer be used in analyses.",
                    confirmLabel: "Delete",
                    danger: true,
                  });
                  if (ok) action.run(async () => { await api.deleteProductDocument(id, d.id); onChanged(); }, "Document deleted.");
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}