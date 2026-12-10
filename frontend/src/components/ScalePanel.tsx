import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Boxes, RefreshCw, Search } from "lucide-react";
import { api, type ApprovalPackage, type ChangeSku, type CountryPlan } from "../api/client";
import { Pill, impactColor } from "./Pill";
import { formatDateTime } from "../utils/formatDate";
import { peek, remember } from "../api/cache";

type Plan = CountryPlan;
const n = (x: number) => x.toLocaleString();

/**
 * Point 4 — the scale story at the top of the Country Plan:
 * 1 change → N SKUs → M countries → X registrations assessed, and the breakdown.
 */
export function ScaleBanner({
  plan,
  productId,
  busy,
  onReassess,
}: {
  plan: Plan;
  productId: string | null;
  busy: boolean;
  onReassess: () => void;
}) {
  const s = plan.scale;
  const counts = plan.countries.reduce<Record<string, number>>((acc, c) => {
    acc[c.impact] = (acc[c.impact] ?? 0) + 1;
    return acc;
  }, {});
  const order = Object.keys(impactColor);

  return (
    <div className="card scale-banner">
      <div className="scale-top">
        <div>
          <div className="card-title" style={{ marginBottom: 4 }}>
            {plan.product.name}
            {plan.product.model ? ` · ${plan.product.model}` : ""}
          </div>
          {s.hasSkus ? (
            <div className="scale-flow">
              <span><strong>1</strong> change</span>
              <span className="arrow">→</span>
              <span><strong>{n(s.skusAffected)}</strong> of {n(s.skusTotal)} SKUs</span>
              <span className="arrow">→</span>
              <span><strong>{s.countries}</strong> countries</span>
              <span className="arrow">→</span>
              <span><strong>{n(s.registrations)}</strong> registrations assessed</span>
            </div>
          ) : (
            <div className="scale-flow">
              <span><strong>1</strong> change</span>
              <span className="arrow">→</span>
              <span><strong>{s.countries}</strong> countries assessed</span>
            </div>
          )}
          <div className="muted-note" style={{ marginTop: 4 }}>
            {s.hasSkus &&
              (s.matchSource === "part-match"
                ? `SKUs matched automatically by changed part${s.matchedParts.length === 1 ? "" : "s"} ${s.matchedParts.join(", ")}`
                : "No specific part identified — all SKUs of the product are in scope")}
            {s.skusExcluded > 0 && ` · ${s.skusExcluded} excluded by RA`}
            {s.lastAssessed &&
              ` · all countries assessed ${formatDateTime(s.lastAssessed.at)} in ${(s.lastAssessed.durationMs / 1000).toFixed(1)} s (${s.lastAssessed.method === "ai" ? "AI + country rules" : "country rules"})`}
          </div>
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={onReassess}>
          <RefreshCw /> Re-assess all countries
        </button>
      </div>

      {s.scopeChangedSinceAssessment && (
        <div className="alert-box" style={{ margin: "10px 0 0" }}>
          <AlertTriangle /> The SKU scope changed since the last bulk assessment — click “Re-assess all countries” to update the other countries.
        </div>
      )}

      <div className="scale-breakdown">
        {order.map((impact) =>
          counts[impact] ? (
            <div key={impact} className={`scale-tile pill-${impactColor[impact]}`}>
              <div className="num">{counts[impact]}</div>
              <div className="lbl">{counts[impact] === 1 ? "country" : "countries"} · {impact}</div>
              {s.hasSkus && <div className="sub">{n(s.byImpact[impact] ?? 0)} registrations</div>}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}

/** Countries × variant groups: registrations of affected SKUs, coloured by the country's impact. */
export function SkuMatrix({ plan }: { plan: Plan }) {
  const s = plan.scale;
  if (!s.hasSkus || !s.groups.length) return null;
  return (
    <div className="card">
      <div className="card-title" style={{ marginBottom: 4 }}>Registrations affected — country × SKU group</div>
      <div className="muted-note" style={{ marginBottom: 10 }}>Number of affected SKU registrations; colour = the country's decision.</div>
      <div className="table-wrap">
        <table className="data-table sku-matrix">
          <thead>
            <tr>
              <th>Country</th>
              {s.groups.map((g) => (
                <th key={g.group}>{g.group}</th>
              ))}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {plan.countries.map((c) => (
              <tr key={c.country}>
                <td>
                  <strong>{c.country}</strong> <span className="muted-note">{c.authority}</span>
                </td>
                {s.groups.map((g) => {
                  const v = g.perCountry[c.country] ?? 0;
                  return (
                    <td key={g.group}>
                      <span className={`matrix-cell ${v ? `pill-${impactColor[c.impact] ?? "gray"}` : "empty"}`} title={`${c.country} · ${g.group}: ${v} registrations — ${c.impact}`}>
                        {v || "·"}
                      </span>
                    </td>
                  );
                })}
                <td><strong>{c.registrations ?? 0}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The SKUs in scope of the change. RA can take a SKU out of (or back into) scope — audited. */
export function AffectedSkus({ id, plan, onChanged }: { id: string; plan: Plan; onChanged: () => void }) {
  const [skus, setSkus] = useState<ChangeSku[] | null>(() => peek<ChangeSku[]>(`change-skus:${id}`) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(25);
  const [busy, setBusy] = useState<string | null>(null);
  // Documents (of the 12) each SKU needs for approval — refreshed when the plan changes.
  const docsFrom = (d: ApprovalPackage) => new Map(d.skus.map((x) => [x.skuCode, x]));
  const [docs, setDocs] = useState<Map<string, ApprovalPackage["skus"][number]> | null>(() => {
    const hit = peek<ApprovalPackage>(`approval-docs:${id}`);
    return hit ? docsFrom(hit) : null;
  });

  useEffect(() => {
    if (!plan.scale.hasSkus) return;
    api.listChangeSkus(id).then((x) => setSkus(remember(`change-skus:${id}`, x))).catch((e) => setError(e instanceof Error ? e.message : "Couldn't load SKUs."));
  }, [id, plan.scale.hasSkus, plan.scale.skusTotal]);

  const planKey = plan.countries.map((c) => `${c.country}:${c.impact}`).join("|") + `|${plan.scale.skusAffected}`;
  useEffect(() => {
    if (!plan.scale.hasSkus) return;
    let cancelled = false;
    api
      .getApprovalDocuments(id)
      .then((d) => !cancelled && setDocs(docsFrom(remember(`approval-docs:${id}`, d))))
      .catch(() => !cancelled && setDocs((x) => x ?? new Map()));
    return () => {
      cancelled = true;
    };
  }, [id, planKey, plan.scale.hasSkus]);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (skus ?? []).filter((s) => !t || `${s.skuCode} ${s.name} ${s.countries.join(" ")}`.toLowerCase().includes(t));
  }, [skus, q]);

  if (!plan.scale.hasSkus) return null;

  const toggle = async (s: ChangeSku) => {
    setBusy(s.skuId);
    setError(null);
    try {
      setSkus(remember(`change-skus:${id}`, await api.setChangeSkuInScope(id, s.skuId, s.excluded)));
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update the SKU.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
        <div>
          <div className="card-title"><Boxes size={15} style={{ verticalAlign: -2 }} /> Affected SKUs</div>
          <div className="muted-note">
            {plan.scale.skusAffected} in scope{plan.scale.skusExcluded ? ` · ${plan.scale.skusExcluded} excluded` : ""} of {plan.scale.skusTotal} product SKUs (demo data)
          </div>
        </div>
        <div className="search-box" style={{ maxWidth: 280 }}>
          <Search />
          <input type="text" placeholder="Search SKU, variant, country…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {error && <div className="alert-box" style={{ marginBottom: 10 }}><AlertTriangle /> {error}</div>}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Variant</th>
              <th>Why in scope</th>
              <th>Registered in</th>
              <th>Documents to generate &amp; send</th>
              <th>In scope</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, limit).map((s) => (
              <tr key={s.skuId} style={s.excluded ? { opacity: 0.55 } : undefined}>
                <td className="mono">{s.skuCode}</td>
                <td style={{ fontSize: 12.5 }}>{s.name}</td>
                <td className="muted-note">{s.matchSource === "part-match" ? `Uses ${s.matchedParts.join(", ")}` : s.matchSource === "manual" ? "Added by RA" : "Whole product"}</td>
                <td>
                  <div className="country-chips">
                    {s.countries.map((c) => {
                      const imp = plan.countries.find((x) => x.country === c)?.impact ?? "Not assessed";
                      return (
                        <span key={c} className={`country-chip pill-${impactColor[imp] ?? "gray"}`} title={`${c}: ${imp}`}>{c}</span>
                      );
                    })}
                  </div>
                </td>
                <td>
                  {s.excluded ? (
                    <span className="muted-note" style={{ fontSize: 12 }}>Out of scope</span>
                  ) : docs === null ? (
                    <span className="muted-note" style={{ fontSize: 12 }}>…</span>
                  ) : docs.get(s.skuCode)?.documents.length ? (
                    docs.get(s.skuCode)!.documents.map((d) => (
                      <span key={d.type} title={`${d.title} — for ${d.countries.join(", ")}`} style={{ marginRight: 6, whiteSpace: "nowrap" }}>
                        <Pill color={d.status === "draft" ? "blue" : d.status === "submitted" ? "green" : d.status === "out-of-date" ? "amber" : "gray"}>{d.code}</Pill>{" "}
                        <span className="muted-note" style={{ fontSize: 11.5 }}>{d.countries.join(", ")}</span>
                      </span>
                    ))
                  ) : (
                    <span className="muted-note" style={{ fontSize: 12 }}>{docs.get(s.skuCode)?.note ?? "Nothing to submit"}</span>
                  )}
                </td>
                <td>
                  <label className="gen-na-toggle">
                    <input type="checkbox" checked={!s.excluded} disabled={busy !== null} onChange={() => toggle(s)} />
                  </label>
                </td>
              </tr>
            ))}
            {skus && filtered.length === 0 && (
              <tr><td colSpan={6} className="muted-note">No SKUs match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {filtered.length > limit && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 10 }}>
          <button className="btn btn-secondary" onClick={() => setLimit((l) => l + 50)}>
            Show more ({filtered.length - limit} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
