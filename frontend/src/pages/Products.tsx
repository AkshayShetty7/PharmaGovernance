import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Package, Plus, AlertTriangle, Search, SearchX, X } from "lucide-react";
import PageHeader from "../components/PageHeader";
import LoadState from "../components/LoadState";
import EmptyState from "../components/EmptyState";
import { api, type ProductInput } from "../api/client";
import { useApi } from "../api/useApi";

const EMPTY: ProductInput = { name: "", model: "", version: "", productLine: "", riskClass: "", markets: "" };

export default function Products() {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useApi(api.listProducts);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<ProductInput>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  // Client-side search across the fields shown on each card.
  const q = query.trim().toLowerCase();
  const visible = (data ?? []).filter(
    (p) =>
      !q ||
      [p.name, p.model, p.version, p.productLine, p.riskClass, p.markets]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
  );

  // The form opens with a short, smooth reveal and closes the same way (see .new-device-reveal).
  const [closing, setClosing] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  // Focus the Name field once the panel has finished opening.
  useEffect(() => {
    if (!adding) return;
    const t = setTimeout(() => nameRef.current?.focus({ preventScroll: true }), 450);
    return () => clearTimeout(t);
  }, [adding]);
  const close = () => {
    setClosing(true);
    setTimeout(() => {
      setAdding(false);
      setClosing(false);
      setForm(EMPTY);
      setSaveError(null);
    }, 260);
  };

  const set = (k: keyof ProductInput) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const created = await api.createProduct(form);
      navigate(`/products/${created.id}`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not create the product.");
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumb="Devices"
        title="Devices"
        subtitle="Registered devices, their dossiers, and how many open changes touch each one."
        action={
          <div className="topbar-actions">
            <div className="search-box" style={{ width: 340 }}>
              <Search />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search devices by name, model, line or market"
                aria-label="Search devices"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  style={{ border: 0, background: "transparent", color: "inherit", cursor: "pointer", padding: 0, display: "flex" }}
                >
                  <X />
                </button>
              )}
            </div>
            {!adding && (
              <button className="btn btn-primary" onClick={() => setAdding(true)}>
                <Plus /> Add Device
              </button>
            )}
          </div>
        }
      />

      {adding && (
        <div className={"new-device-reveal" + (closing ? " closing" : "")}>
        <div className="card new-device-card" style={{ marginBottom: 16 }}>
          <div className="form-section-title">New Product</div>
          <div className="field-2col">
            <div className="field">
              <div className="field-label">Name <span className="req">*</span></div>
              <input
                type="text"
                value={form.name}
                onChange={set("name")}
                ref={nameRef}
              />
            </div>
            <div className="field">
              <div className="field-label">Model</div>
              <input type="text" value={form.model} onChange={set("model")} />
            </div>
          </div>
          <div className="field-2col">
            <div className="field">
              <div className="field-label">Version</div>
              <input type="text" value={form.version} onChange={set("version")} />
            </div>
            <div className="field">
              <div className="field-label">Product Line</div>
              <input type="text" value={form.productLine} onChange={set("productLine")} />
            </div>
          </div>
          <div className="field-2col">
            <div className="field">
              <div className="field-label">Risk Class</div>
              <input type="text" placeholder="e.g. Class II / Class IIb" value={form.riskClass} onChange={set("riskClass")} />
            </div>
            <div className="field">
              <div className="field-label">Markets</div>
              <input type="text" placeholder="e.g. US, EU" value={form.markets} onChange={set("markets")} />
            </div>
          </div>
          {saveError && (
            <div className="alert-box">
              <AlertTriangle />
              {saveError}
            </div>
          )}
          <div className="form-footer" style={{ marginTop: 0 }}>
            <button className="btn btn-secondary" onClick={close} disabled={saving || closing}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save} disabled={saving || closing || !form.name.trim()}>
              {saving ? "Saving…" : "Create & open dossier"}
            </button>
          </div>
        </div>
        </div>
      )}

      <LoadState
        loading={loading}
        error={error}
        onRetry={reload}
        skeleton="cards"
        empty={data && data.length === 0 && !adding ? "No devices yet" : undefined}
        emptyHint="Add a device to keep its dossier, BOM and certificates in one place."
        emptyIcon={Package}
        emptyAction={{ label: "Add Device", icon: Plus, onClick: () => setAdding(true) }}
      >
        <div className="empty-grid">
          {visible.map((p) => (
            <div
              className="simple-card"
              key={p.id}
              style={{ cursor: "pointer" }}
              onClick={() => navigate(`/products/${p.id}`)}
            >
              <div className="product-overview-head">
                <div className="product-icon">
                  <Package size={20} />
                </div>
                <div>
                  <div className="simple-card-title" style={{ marginBottom: 2 }}>{p.name}</div>
                  <div className="simple-card-sub" style={{ marginBottom: 0 }}>
                    {[p.model, p.version].filter(Boolean).join(" · ") || "—"}
                  </div>
                </div>
              </div>
              <div className="kv-list">
                <div className="kv-row"><span className="kv-label">Product Line</span><span className="kv-value">{p.productLine || "—"}</span></div>
                <div className="kv-row"><span className="kv-label">Risk Class</span><span className="kv-value">{p.riskClass || "—"}</span></div>
                <div className="kv-row"><span className="kv-label">Markets</span><span className="kv-value">{p.markets || "—"}</span></div>
                <div className="kv-row"><span className="kv-label">Open Changes</span><span className="kv-value">{p.openChanges ?? "—"}</span></div>
              </div>
            </div>
          ))}
        </div>
        {data && data.length > 0 && visible.length === 0 && (
          <EmptyState
            icon={SearchX}
            title={<>No devices match “{query.trim()}”</>}
            hint="Try a different name, model, product line or market."
            action={{ label: "Clear search", icon: X, onClick: () => setQuery("") }}
          />
        )}
      </LoadState>
    </div>
  );
}