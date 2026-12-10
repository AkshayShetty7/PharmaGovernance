import { Fragment, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight, GitBranch, Loader2, Network, Sparkles } from "lucide-react";
import { api, type RelatedEffects, type SharedComponentImpact as Impact } from "../api/client";
import { confirmDialog } from "./ConfirmDialog";
import { peek, remember } from "../api/cache";
import { Pill } from "./Pill";

/** Loads the shared-part impact of a change (other products using the changed part). */
export function useSharedParts(id: string, tick = 0) {
  const ck = `shared-parts:${id}`;
  const [data, setData] = useState<Impact | null | undefined>(() => peek<Impact>(ck)); // undefined = loading
  useEffect(() => {
    let cancelled = false;
    api.getSharedParts(id).then((d) => !cancelled && setData(remember(ck, d))).catch(() => !cancelled && setData((x) => x ?? null));
    return () => {
      cancelled = true;
    };
  }, [id, tick]);
  return data;
}

/**
 * Tab 1, inside "Affected SKUs": every OTHER product whose BOM uses the changed part,
 * its SKUs and countries, the documents that mention the part, and a button to create
 * linked change requests.
 */
export default function SharedComponentImpact({ id, asCard = false }: { id: string; asCard?: boolean }) {
  const navigate = useNavigate();
  const [tick, setTick] = useState(0);
  const data = useSharedParts(id, tick);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [effects, setEffects] = useState<RelatedEffects | null>(null);
  const [effectsBusy, setEffectsBusy] = useState(false);
  const [effectsError, setEffectsError] = useState<string | null>(null);

  // Pre-select the exact matches that have no linked change yet.
  useEffect(() => {
    if (data) setSelected(new Set(data.products.filter((p) => p.match === "same-part" && !p.linkedChange).map((p) => p.productId)));
  }, [data]);

  if (data === undefined)
    return (
      <div className={asCard ? "card" : undefined} style={{ ...(asCard ? {} : { borderTop: "1px solid var(--ink-100)", marginTop: 14, paddingTop: 14 }), display: "flex", alignItems: "center", gap: 8, color: "var(--ink-500)", fontSize: 13 }}>
        <Loader2 size={16} className="spin" /> Looking for other products that use this part…
        <style>{"@keyframes spin{to{transform:rotate(360deg)}} .spin{animation:spin 1s linear infinite}"}</style>
      </div>
    );
  if (!data || data.reason === "no-part") return null;
  const parts = data.changedParts.map((p) => p.partNumber).join(", ");

  const toggle = (pid: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(pid)) n.delete(pid);
      else n.add(pid);
      return n;
    });

  const create = async () => {
    const chosen = data.products.filter((p) => selected.has(p.productId));
    const ok = await confirmDialog({
      title: `Create ${chosen.length} linked change request${chosen.length === 1 ? "" : "s"}?`,
      message: `One change request per product (${chosen.map((p) => p.model || p.name).join(", ")}), each with its own AI assessment, linked to ${data.changeId}.`,
      confirmLabel: "Create",
    });
    if (!ok) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await api.createLinkedChanges(id, chosen.map((p) => p.productId));
      const made = r.created.map((c) => c.changeId).join(", ");
      setMessage({
        ok: true,
        text: `${r.created.length ? `Created ${made}. Their assessments are running.` : "Nothing created."}${r.skipped.length ? ` Skipped ${r.skipped.length}: ${r.skipped.map((s) => s.reason).join("; ")}` : ""}`,
      });
      setTick((t) => t + 1);
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Could not create the linked changes." });
    } finally {
      setBusy(false);
    }
  };

  const suggest = async () => {
    setEffectsBusy(true);
    setEffectsError(null);
    try {
      setEffects(await api.suggestRelatedEffects(id));
    } catch (err) {
      setEffectsError(err instanceof Error ? err.message : "Could not get suggestions.");
    } finally {
      setEffectsBusy(false);
    }
  };

  const sure = data.products.filter((p) => p.match === "same-part");

  return (
    <div className={asCard ? "card" : undefined} style={asCard ? undefined : { borderTop: "1px solid var(--ink-100)", marginTop: 14, paddingTop: 14 }}>
      <div className="card-title" style={{ marginBottom: 6 }}>
        <Network size={15} style={{ verticalAlign: -2 }} /> Other products using this part
      </div>

      {data.reason === "not-shared" ? (
        <div className="muted-note">No other product's BOM uses {parts}.</div>
      ) : (
        <>
          <div style={{ fontSize: 13.5, color: "var(--ink-700)", marginBottom: 10 }}>
            <span className="mono">{parts}</span> is also used in <strong>{data.totals.products}</strong> other product
            {data.totals.products === 1 ? "" : "s"} → <strong>{data.totals.skus}</strong> SKUs → <strong>{data.totals.countries}</strong> countries
            {" · "}
            <strong>{data.totals.documents}</strong> document{data.totals.documents === 1 ? "" : "s"} mention it
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 28 }} />
                  <th>Product</th>
                  <th>Part used</th>
                  <th>SKUs</th>
                  <th>Registered in</th>
                  <th>Documents to review</th>
                  <th>Linked change</th>
                </tr>
              </thead>
              <tbody>
                {data.products.map((p) => (
                  <Fragment key={p.productId}>
                    <tr>
                      <td>
                        {!p.linkedChange && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${p.name}`}
                            checked={selected.has(p.productId)}
                            onChange={() => toggle(p.productId)}
                          />
                        )}
                      </td>
                      <td>
                        <Link to={`/products/${p.productId}`} style={{ fontWeight: 600 }}>{p.name}</Link>
                        {p.model && <span className="muted-note"> · {p.model}</span>}
                      </td>
                      <td>
                        {p.parts.map((x) => (
                          <div key={x.partNumber}>
                            <span className="mono">{x.partNumber}</span>
                            {p.match === "possible" && (
                              <span title={`Same description and supplier as ${x.matchesChanged}, different part number`}>
                                {" "}<Pill color="amber">Possible match — confirm</Pill>
                              </span>
                            )}
                            {x.description && <div className="muted-note" style={{ fontSize: 12 }}>{x.description}</div>}
                          </div>
                        ))}
                      </td>
                      <td>
                        {p.skusTotal ? (
                          <>
                            <strong>{p.skusAffected}</strong> <span className="muted-note">of {p.skusTotal}</span>
                          </>
                        ) : (
                          <span className="muted-note">No SKUs</span>
                        )}
                      </td>
                      <td>
                        <div className="country-chips">
                          {p.countries.length ? p.countries.map((c) => <span key={c} className="country-chip pill-gray">{c}</span>) : <span className="muted-note">—</span>}
                        </div>
                      </td>
                      <td>
                        <button className="link-btn" onClick={() => setOpen(open === p.productId ? null : p.productId)}>
                          {open === p.productId ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {p.documents.length} document{p.documents.length === 1 ? "" : "s"}
                        </button>
                      </td>
                      <td>
                        {p.linkedChange ? (
                          <button className="link-btn mono" onClick={() => navigate(`/change-requests/${encodeURIComponent(p.linkedChange!.id)}/product-knowledge`)}>
                            {p.linkedChange.id}
                          </button>
                        ) : (
                          <span className="muted-note">—</span>
                        )}
                      </td>
                    </tr>
                    {open === p.productId && (
                      <tr>
                        <td />
                        <td colSpan={6} style={{ background: "var(--ink-50)" }}>
                          <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Passages that mention the part</div>
                          {p.documents.length === 0 && <div className="muted-note">No uploaded document mentions it.</div>}
                          {p.documents.map((d) => (
                            <div key={d.documentId} style={{ marginBottom: 8, fontSize: 12.5 }}>
                              <strong>{d.fileName}</strong> <span className="muted-note">· {d.docType}</span>
                              <div className="muted-note" style={{ marginTop: 2 }}>“{d.excerpt}”</div>
                            </div>
                          ))}
                          <div style={{ fontSize: 12.5, fontWeight: 600, margin: "10px 0 4px" }}>Also review for a {data.changeType.toLowerCase()} change</div>
                          <div className="muted-note">{data.docTypesToReview.join(" · ")}</div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {message && (
            <div className={message.ok ? "" : "alert-box"} style={{ fontSize: 13, margin: "10px 0", color: message.ok ? "var(--green-600)" : undefined }}>
              {message.text}
            </div>
          )}

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
            <button className="btn btn-primary" disabled={busy || selected.size === 0} onClick={create}>
              {busy ? <Loader2 className="spin" /> : <GitBranch />} Create linked change requests ({selected.size})
            </button>
            <span className="muted-note" style={{ fontSize: 12 }}>
              From the BOMs on file{sure.length < data.products.length ? " · possible matches are not selected by default" : ""}. Regulatory Affairs confirms what needs action.
            </span>
          </div>
        </>
      )}

      <div style={{ marginTop: 14 }}>
        {!effects && (
          <button className="btn btn-secondary" disabled={effectsBusy} onClick={suggest}>
            {effectsBusy ? <Loader2 className="spin" /> : <Sparkles />} Suggest related effects in this product (AI)
          </button>
        )}
        {effectsError && <div className="alert-box" style={{ marginTop: 8 }}>{effectsError}</div>}
        {effects && (
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              <Sparkles size={13} style={{ verticalAlign: -2 }} /> AI-suggested related effects{" "}
              <span className="muted-note" style={{ fontWeight: 400 }}>· {effects.note}</span>
            </div>
            {effects.effects.length === 0 && <div className="muted-note">No other parts look affected.</div>}
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
              {effects.effects.map((e, i) => (
                <li key={i}>
                  <strong>{e.area}</strong>
                  {e.partNumber && <span className="mono"> ({e.partNumber})</span>} — {e.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <style>{"@keyframes spin{to{transform:rotate(360deg)}} .spin{animation:spin 1s linear infinite}"}</style>
    </div>
  );
}

/** One-line summary for other tabs (Country Plan, Documents). */
export function SharedPartsNote({ id, variant }: { id: string; variant: "country-plan" | "documents" }) {
  const data = useSharedParts(id);
  if (!data || data.reason !== "ok" || data.totals.products === 0) return null;
  const parts = data.changedParts.map((p) => p.partNumber).join(", ");
  return (
    <div className="card" style={{ padding: "10px 14px", marginBottom: 14, fontSize: 13.5, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <Network size={15} style={{ color: "var(--brand)" }} />
      {variant === "country-plan" ? (
        <span>
          <strong>+ {data.totals.products} other product{data.totals.products === 1 ? "" : "s"}</strong> use{" "}
          <span className="mono">{parts}</span> ({data.totals.skus} SKUs, {data.totals.countries} countries).
        </span>
      ) : (
        <span>
          <span className="mono">{parts}</span> also appears in {data.totals.documents} document{data.totals.documents === 1 ? "" : "s"} of{" "}
          {data.totals.products} other product{data.totals.products === 1 ? "" : "s"}.
        </span>
      )}
      <Link to={`/change-requests/${encodeURIComponent(id)}/product-knowledge`}>View in Product Knowledge ›</Link>
    </div>
  );
}

/** Header line: what this change is linked to. */
export function ChangeLinksLine({ id }: { id: string }) {
  type Links = Awaited<ReturnType<typeof api.getChangeLinks>>;
  const [links, setLinks] = useState<Links | null>(() => peek<Links>(`links:${id}`) ?? null);
  useEffect(() => {
    let cancelled = false;
    api.getChangeLinks(id).then((l) => !cancelled && setLinks(remember(`links:${id}`, l))).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (!links || (!links.parent && links.children.length === 0)) return null;
  const go = (cid: string) => `/change-requests/${encodeURIComponent(cid)}/product-knowledge`;
  return (
    <div style={{ fontSize: 13, color: "var(--ink-700)", margin: "-4px 0 10px", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <GitBranch size={14} style={{ color: "var(--ink-400)" }} />
      {links.parent && (
        <span>
          Linked to <Link className="mono" to={go(links.parent.id)}>{links.parent.id}</Link> ({links.parent.product}) — shared part{" "}
          <span className="mono">{links.parent.parts.join(", ")}</span>
        </span>
      )}
      {links.children.length > 0 && (
        <span>
          Linked changes:{" "}
          {links.children.map((c, i) => (
            <Fragment key={c.id}>
              {i > 0 && ", "}
              <Link className="mono" to={go(c.id)}>{c.id}</Link> <span className="muted-note">({c.product})</span>
            </Fragment>
          ))}
        </span>
      )}
    </div>
  );
}
