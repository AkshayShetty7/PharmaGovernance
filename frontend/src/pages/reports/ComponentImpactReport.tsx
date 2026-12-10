import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, Cpu, Search } from "lucide-react";
import LoadState from "../../components/LoadState";
import { CertStatusPill, Pill } from "../../components/Pill";
import { useApi } from "../../api/useApi";
import { certificationApi, type ComponentImpact } from "../../api/certifications";
import { overallColor } from "../../api/compliance";
import { formatDate } from "../../utils/formatDate";
import { Kpi } from "./ReportParts";

/**
 * "If this shared component changes, which other products may be affected?"
 * Built from the product BOMs (same where-used data as the change request's shared-component step).
 */
export default function ComponentImpactReport() {
  const [params, setParams] = useSearchParams();
  const part = params.get("part");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const list = useApi(() => certificationApi.components(search), [search]);

  const select = (pn: string | null) => {
    const next = new URLSearchParams(params);
    if (pn) next.set("part", pn);
    else next.delete("part");
    setParams(next, { replace: false });
  };

  if (part) return <Impact partNumber={part} onBack={() => select(null)} />;

  return (
    <div className="card scroll-card">
      <div className="card-header">
        <div>
          <div className="card-title">Components shared across products</div>
        </div>
      </div>
      <form
        className="ct-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <div className="search-box">
          <Search size={15} style={{ color: "var(--ink-400)" }} />
          <input type="text" value={q} placeholder="Part number or description…" onChange={(e) => setQ(e.target.value)} style={{ border: "none", boxShadow: "none" }} />
        </div>
        <button className="btn btn-secondary" type="submit">Search</button>
        {search && <span className="btn-ghost" style={{ cursor: "pointer" }} onClick={() => { setQ(""); setSearch(""); }}>Show shared only</span>}
      </form>
      <LoadState
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        inline
        skeleton="table"
        empty={list.data && list.data.length === 0 ? (search ? "No part matches your search" : "No shared components yet") : undefined}
        emptyHint={search ? "Try another part number or description." : "Components used by more than one product appear here."}
      >
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Component</th><th>Description</th><th>Supplier</th><th>Products using it</th><th>Products</th><th /></tr></thead>
            <tbody>
              {(list.data ?? []).map((c) => (
                <tr key={c.partNumber} className="clickable" onClick={() => select(c.partNumber)}>
                  <td className="mono" style={{ fontWeight: 600 }}>{c.partNumber}</td>
                  <td>{c.description ?? "—"}</td>
                  <td>{c.supplier ?? "—"}</td>
                  <td><Pill color={c.productCount > 1 ? "blue" : "gray"}>{c.productCount}</Pill></td>
                  <td style={{ fontSize: 12.5 }}>{c.products.join(", ")}</td>
                  <td><ChevronRight className="row-chevron" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </LoadState>
    </div>
  );
}

function Impact({ partNumber, onBack }: { partNumber: string; onBack: () => void }) {
  const data = useApi(() => certificationApi.componentImpact(partNumber), [partNumber]);
  const d = data.data;
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <span className="btn-ghost" style={{ cursor: "pointer" }} onClick={onBack}>← All components</span>
      </div>
      <LoadState loading={data.loading} error={data.error} onRetry={data.reload} skeleton="stats">
        {d && <ImpactView d={d} />}
      </LoadState>
    </>
  );
}

function ImpactView({ d }: { d: ComponentImpact }) {
  const [open, setOpen] = useState<string[]>(d.products.map((p) => p.productId));
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  return (
    <>
      <div className="stat-grid six">
        <Kpi label="Affected Products" value={d.totals.products} />
        <Kpi label="SKUs Using It" value={d.totals.skus} />
        <Kpi label="Countries (SKU registrations)" value={d.totals.countries} />
        <Kpi label="Certifications" value={d.totals.certifications} />
        <Kpi label="Documents Mentioning It" value={d.totals.documents} sub="Potentially impacted" />
        <Kpi label="Source" value="BOM" sub="Exact part-number match" />
      </div>
      <div className="card">
        <div className="ct-root">
          <Cpu size={16} /> {d.component.partNumber}
          {d.component.description && <span style={{ fontWeight: 500 }}>— {d.component.description}</span>}
        </div>
        {d.products.length === 0 ? (
          <p className="muted-note">No product BOM uses this part.</p>
        ) : (
          <ul className="ct-tree">
            {d.products.map((p) => (
              <li key={p.productId}>
                <div className="ct-tree-head" onClick={() => toggle(p.productId)}>
                  {open.includes(p.productId) ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  <strong style={{ color: "var(--ink-900)" }}>{p.name}</strong>
                  <span className="muted-note">{p.model}</span>
                  <span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Pill color="blue">{p.skusAffected}/{p.skusTotal} SKUs</Pill>
                    <Pill color="gray">{p.certifications.length} certifications</Pill>
                    <Pill color={p.documents.length ? "amber" : "gray"}>{p.documents.length} documents</Pill>
                  </span>
                </div>
                {open.includes(p.productId) && (
                  <div className="ct-tree-body">
                    <div className="ct-section-title">BOM line</div>
                    <div style={{ fontSize: 12.5 }}>
                      {p.bomLines.map((b) => (
                        <div key={b.partNumber}><span className="mono">{b.partNumber}</span> — {b.description ?? "—"} ({b.supplier ?? "—"})</div>
                      ))}
                      {p.countries.length > 0 && <div className="muted-note">Registered (SKUs) in: {p.countries.join(", ")}</div>}
                    </div>

                    <div className="ct-section-title">Certifications / geography</div>
                    {p.certifications.length === 0 ? (
                      <p className="muted-note">No tracked certifications.</p>
                    ) : (
                      <table className="data-table">
                        <thead><tr><th>Geography</th><th>Certification</th><th>Expiry</th><th>Status</th><th>Compliance</th><th>Readiness</th></tr></thead>
                        <tbody>
                          {p.certifications.map((c) => (
                            <tr key={c.id}>
                              <td>{c.geography}</td>
                              <td><Link to={`/certifications/${c.id}`}>{c.certType}</Link></td>
                              <td>{c.expiresOn ? formatDate(c.expiresOn) : "No expiry"}</td>
                              <td><CertStatusPill status={c.status} /></td>
                              <td>
                                {c.complianceStatus && c.validationId ? (
                                  <Link to={`/compliance/validations/${c.validationId}`}><Pill color={overallColor[c.complianceStatus]}>{c.complianceStatus}</Pill></Link>
                                ) : (
                                  <span className="muted-note">—</span>
                                )}
                              </td>
                              <td className="muted-note">{c.readiness}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}

                    <div className="ct-section-title">Documents potentially impacted</div>
                    {p.documents.length === 0 ? (
                      <p className="muted-note">No uploaded document mentions this part number.</p>
                    ) : (
                      p.documents.map((doc) => (
                        <div key={doc.documentId} style={{ fontSize: 12.5, marginBottom: 8 }}>
                          <strong>{doc.fileName}</strong> <span className="muted-note">({doc.docType})</span>
                          <div className="ct-excerpt">{doc.excerpt}</div>
                        </div>
                      ))
                    )}
                    <div style={{ marginTop: 8 }}>
                      <Link to={`/products/${p.productId}`} className="btn-ghost">Open product →</Link>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="muted-note" style={{ marginTop: 10 }}>
          To start the regulatory assessment for a change to this component, create a change request; its shared-component
          step can create linked change requests for these products.
        </p>
      </div>
    </>
  );
}