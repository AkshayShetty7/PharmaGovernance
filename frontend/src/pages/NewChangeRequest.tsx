import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUp, FileSpreadsheet, FileText, Loader2, Paperclip, Sparkles, X, AlertTriangle, Package, Tag, Globe } from "lucide-react";
import { api, type ApiProduct, type ProductDetection } from "../api/client";
import OfflineNotice from "../components/OfflineNotice";
import Select from "../components/Select";
import DropOverlay from "../components/DropOverlay";

// Keep in sync with backend/src/utils/documentText.ts and utils/markets.ts
const ACCEPTED_EXTENSIONS = [".pdf", ".doc", ".docx", ".rtf", ".odt", ".pptx", ".xlsx", ".csv", ".txt", ".md"];
const MAX_FILE_MB = 10;
const MAX_FILES = 5;
const MIN_DESCRIPTION = 10;
const AUTO = "__auto__";
const NEW_PRODUCT = "__new__";

const MARKET_CHOICES = [
  { value: "US", label: "US — FDA", markets: ["US"] },
  { value: "EU", label: "EU — MDR", markets: ["EU"] },
  { value: "US,EU", label: "US + EU", markets: ["US", "EU"] },
];

// Keep in sync with CHANGE_CATEGORIES in backend/src/pipeline/changeAnalysisPipeline.ts
const CHANGE_TYPES = ["Design", "Material", "Software", "Supplier", "Labeling", "Packaging", "Manufacturing", "Other"];

const EXAMPLES = [
  "Replace the air-in-line sensor IP-AIL-07 on the IP-410 infusion pump with a sensor from a new supplier.",
  "The battery cell in the cardiac monitor CM-220 is changing to Supplier B with NMC chemistry.",
  "Update the insulin pump IN-60 firmware to add a new BLE pairing method.",
  "Switch sterilisation of the IV administration set from ethylene oxide to gamma.",
];


function extOf(name: string) {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i).toLowerCase();
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}


export default function NewChangeRequest() {
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [productId, setProductId] = useState(AUTO);
  const [detection, setDetection] = useState<ProductDetection | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [marketChoice, setMarketChoice] = useState("US"); // US by default
  const [changeType, setChangeType] = useState(""); // "" = let the AI classify
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ text: string; files: string[] } | null>(null);

  const markets = MARKET_CHOICES.find((m) => m.value === marketChoice)!.markets;

  const loadProducts = () => {
    setProductsError(null);
    return api
      .listProducts()
      .then(setProducts)
      .catch((err) => setProductsError(err.message))
      .finally(() => setProductsLoaded(true));
  };
  useEffect(() => {
    loadProducts();
  }, []);

  const isAuto = productId === AUTO;
  const detectedId = isAuto ? detection?.product?.id : undefined;

  // Auto-detect the product from what's being typed (debounced).
  useEffect(() => {
    if (!isAuto) return;
    const text = description.trim();
    if (text.length < 8) {
      setDetection(null);
      return;
    }
    const t = setTimeout(() => {
      setDetecting(true);
      api
        .detectProduct(text)
        .then(setDetection)
        .catch(() => setDetection(null))
        .finally(() => setDetecting(false));
    }, 600);
    return () => clearTimeout(t);
  }, [isAuto, description]);

  // Grow the input with its content (up to a limit), like a chat composer.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [description]);

  const addFiles = (incoming: FileList | File[]) => {
    const errors: string[] = [];
    const next = [...files];
    for (const f of Array.from(incoming)) {
      if (!ACCEPTED_EXTENSIONS.includes(extOf(f.name))) errors.push(`${f.name}: unsupported type`);
      else if (f.size > MAX_FILE_MB * 1024 * 1024) errors.push(`${f.name}: larger than ${MAX_FILE_MB} MB`);
      else if (next.some((x) => x.name === f.name)) errors.push(`${f.name}: already attached`);
      else if (next.length >= MAX_FILES) errors.push(`${f.name}: at most ${MAX_FILES} files`);
      else next.push(f);
    }
    setFiles(next);
    setFileErrors(errors);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  };

  const hasInput = description.trim().length >= MIN_DESCRIPTION || files.length > 0;
  const productOk = isAuto ? !!detectedId || files.length > 0 : !!productId;
  const canSubmit = productOk && hasInput && !submitting;
  const hint = hasInput && !productOk ? "Mention the product name or model, or select the product above" : "";

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitError(null);
    setSent({ text: description.trim(), files: files.map((f) => f.name) });
    try {
      const result = await api.submitChangeRequest({
        productId: isAuto ? detectedId ?? "" : productId,
        changeType: changeType || undefined,
        changeDescription: description.trim(),
        targetMarkets: markets,
        files,
      });
      navigate(`/change-requests/${encodeURIComponent(result.detail.id)}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Submission failed.");
      setSubmitting(false);
      setSent(null);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };


  return (
    <>
    {/* Header bar: title + product, change type and market (same 72px bar as other pages) */}
    <div className="page-header" style={{ marginBottom: 0 }}>
      <div className="topbar-title">New change request</div>
      <div className="topbar-actions">
        <Select
          aria-label="Product"
          icon={Package}
          // Auto mode: the detected product shows right here (and is used on submit).
          prefix={isAuto && detectedId ? "Detected: " : "Product: "}
          className={"header-select" + (isAuto && detectedId ? " detected" : "")}
          menuClassName="slim-scroll"
          value={isAuto && detectedId ? detectedId : productId}
          disabled={!productsLoaded || !!productsError}
          onChange={(e) => (e.target.value === NEW_PRODUCT ? navigate("/products") : setProductId(e.target.value))}
        >
          <option value={AUTO}>{isAuto && detecting ? "Detecting…" : "Auto-detect"}</option>
          {products.length > 0 && (
            <optgroup label={`All products (${products.length})`}>
              {[...products]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.model ? ` (${p.model})` : ""}
                  </option>
                ))}
            </optgroup>
          )}
          <option value={NEW_PRODUCT}>+ Add new product…</option>
        </Select>

        <Select aria-label="Change type" icon={Tag} prefix="Change type: " className="header-select" value={changeType} onChange={(e) => setChangeType(e.target.value)}>
          <option value="">Auto (AI)</option>
          {CHANGE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>

        <Select aria-label="Regulatory market" icon={Globe} className="header-select" value={marketChoice} onChange={(e) => setMarketChoice(e.target.value)}>
          {MARKET_CHOICES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      </div>
    </div>
    <DropOverlay
      disabled={submitting}
      onDrop={(dt) => addFiles(dt.files)}
      title="Drop files to attach"
      hint={`Change notices, specs, BOMs… (${ACCEPTED_EXTENSIONS.join(", ")} · up to ${MAX_FILES} files, ${MAX_FILE_MB} MB each)`}
    />
    <div style={{ display: "flex", flexDirection: "column", minHeight: "calc(100vh - 120px)", maxWidth: 860, width: "100%", margin: "0 auto" }}>
      <div style={{ marginTop: 12 }} />
      {/* Middle: welcome / sent message (or a centred notice when the device list couldn't load) */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", padding: "24px 0" }}>
        {productsError && !sent ? (
          <OfflineNotice error={productsError} what="the device list" onRetry={loadProducts} />
        ) : sent ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div
              style={{
                alignSelf: "flex-end",
                maxWidth: "80%",
                background: "var(--brand-light)",
                border: "1px solid var(--blue-100)",
                borderRadius: "16px 16px 4px 16px",
                padding: "12px 16px",
                fontSize: 14,
                lineHeight: 1.6,
                color: "var(--ink-900)",
                whiteSpace: "pre-wrap",
              }}
            >
              {sent.text || <em style={{ color: "var(--ink-500)" }}>(no description — see attached documents)</em>}
              {sent.files.length > 0 && (
                <div style={{ marginTop: 8, fontSize: 12.5, color: "var(--ink-500)", display: "flex", alignItems: "center", gap: 5 }}>
                  <Paperclip size={13} /> {sent.files.join(", ")}
                </div>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--ink-500)", fontSize: 14 }}>
              <span
                style={{
                  width: 30, height: 30, borderRadius: "50%", background: "var(--brand-solid)", color: "#fff",
                  display: "grid", placeItems: "center", flexShrink: 0,
                }}
              >
                <Sparkles size={15} />
              </span>
              <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
              Saving the change — the {markets.join(" + ")} assessment then runs in the background…
            </div>
          </div>
        ) : (
          <div style={{ textAlign: "center" }}>
            <div
              style={{
                width: 48, height: 48, borderRadius: 14, background: "var(--brand-light)", color: "var(--brand)",
                display: "grid", placeItems: "center", margin: "0 auto 14px",
              }}
            >
              <Sparkles size={22} />
            </div>
            <h1 className="page-title" style={{ margin: 0 }}>What's changing?</h1>
            <p className="page-subtitle" style={{ marginTop: 6 }}>
              Describe a product change. We'll find the product, pull its BOM, certificates and technical file, and assess it for{" "}
              {markets.join(" + ")}.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10, marginTop: 22, textAlign: "left" }}>
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => {
                    setDescription(ex);
                    textRef.current?.focus();
                  }}
                  className="example-chip"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom: composer */}
      <div style={{ position: "sticky", bottom: 16 }}>
        {(submitError || fileErrors.length > 0) && (
          <div className="alert-box" style={{ marginBottom: 8 }}>
            <AlertTriangle />
            <div>
              {submitError && <div>{submitError}</div>}
              {fileErrors.map((m) => (
                <div key={m}>{m}</div>
              ))}
            </div>
          </div>
        )}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          style={{
            background: "var(--white)",
            border: `1.5px ${dragOver ? "dashed var(--brand)" : "solid var(--border)"}`,
            borderRadius: 20,
            boxShadow: "var(--shadow-pop)",
            padding: "10px 12px 10px 14px",
          }}
        >
          {files.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
              {files.map((f) => {
                const isSheet = [".xlsx", ".csv"].includes(extOf(f.name));
                return (
                  <span
                    key={f.name}
                    style={{
                      display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 8px 6px 10px",
                      background: "var(--ink-50)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 12.5,
                    }}
                  >
                    {isSheet ? <FileSpreadsheet size={14} color="var(--green-600)" /> : <FileText size={14} color="var(--red-600)" />}
                    <span style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                    <span style={{ color: "var(--ink-400)" }}>{formatSize(f.size)}</span>
                    {!submitting && (
                      <X size={14} style={{ cursor: "pointer", color: "var(--ink-400)" }} aria-label={`Remove ${f.name}`}
                        onClick={() => setFiles((all) => all.filter((x) => x.name !== f.name))} />
                    )}
                  </span>
                );
              })}
            </div>
          )}

          <textarea
            ref={textRef}
            rows={1}
            value={description}
            maxLength={2000}
            disabled={submitting}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Describe the change, e.g. “Replace the pressure sensor on the IP-410 infusion pump…”"
            style={{
              width: "100%", border: "none", outline: "none", resize: "none", background: "transparent",
              fontSize: 14.5, lineHeight: 1.55, padding: "6px 2px", minHeight: 28, boxShadow: "none",
              fontFamily: "inherit", color: "var(--ink-900)",
            }}
          />

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 4 }}>
            <button
              type="button"
              title={`Attach documents (${ACCEPTED_EXTENSIONS.join(", ")} · up to ${MAX_FILES} files, ${MAX_FILE_MB} MB each)`}
              aria-label="Attach documents"
              disabled={submitting}
              onClick={() => fileInput.current?.click()}
              className="icon-btn"
            >
              <Paperclip size={16} />
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              accept={ACCEPTED_EXTENSIONS.join(",")}
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />

            <span style={{ flex: 1, fontSize: 12, color: "var(--ink-400)", textAlign: "right" }}>
              {hint || `${description.length}/2000 · Enter to send, Shift+Enter for a new line`}
            </span>

            <button
              type="button"
              aria-label="Submit for analysis"
              disabled={!canSubmit}
              onClick={submit}
              className="send-btn"
              style={{
                width: 36, height: 36, borderRadius: "50%", border: "none",
                background: canSubmit ? "var(--brand-solid)" : "var(--ink-200)",
                color: "#fff", display: "grid", placeItems: "center", cursor: canSubmit ? "pointer" : "not-allowed",
              }}
            >
              {submitting ? <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> : <ArrowUp size={18} />}
            </button>
          </div>
        </div>
      </div>
      <style>{"@keyframes spin{to{transform:rotate(360deg)}}"}</style>
    </div>
    </>
  );
}