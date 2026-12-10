import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Pencil, RotateCcw, Save, Sparkles } from "lucide-react";
import { api, type ContentBlockView } from "../api/client";
import { markdownToHtml } from "../utils/markdown";
import { confirmDialog } from "./ConfirmDialog";
import GenerationLoader from "./GenerationLoader";

/**
 * "Write once, reuse everywhere": the product-level text that every generated
 * document (CER, CEP, TD summary, RMF, PSUR …) inserts word-for-word.
 * RA edits a block here once; documents pick it up on their next generation,
 * and existing drafts built from the old text are flagged "out of date".
 */
export default function SharedContentCard({ productId }: { productId: string }) {
  const [blocks, setBlocks] = useState<ContentBlockView[] | null>(null);
  const [changed, setChanged] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const apply = (r: { blocks: ContentBlockView[]; techFileChanged: string[] }) => {
    setBlocks(r.blocks);
    setChanged(r.techFileChanged);
  };

  const load = useCallback(async (extract = false) => {
    setError(null);
    try {
      apply(await api.getContentBlocks(productId, extract));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load shared content.");
    }
  }, [productId]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<{ blocks: ContentBlockView[]; techFileChanged: string[] }>) => {
    setBusy(key);
    setError(null);
    try {
      apply(await fn());
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  };

  const reset = async (b: ContentBlockView) => {
    const ok = await confirmDialog({
      title: `Reset “${b.title}”?`,
      message: "Your edit is removed and the text is extracted again from the technical file by the AI.",
      confirmLabel: "Reset",
    });
    if (ok) run(b.key, () => api.resetContentBlock(productId, b.key));
  };

  const missing = (blocks ?? []).some((b) => b.editable && b.source === "Not available");

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div>
          <div className="card-title" style={{ marginBottom: 4 }}>Shared content (used in every generated document)</div>
          <div className="muted-note" style={{ maxWidth: 680 }}>
            Written once, reused word-for-word in the CER, CEP, TD summary, risk management file, PSUR and the other
            generated documents. Text blocks are extracted by the AI from the technical file — review them and edit here.
            Tables come straight from the product record, BOM and certificates.
          </div>
        </div>
        {missing && (
          <button className="btn btn-secondary" disabled={busy !== null} onClick={() => run("extract", () => api.getContentBlocks(productId, true))}>
            <Sparkles /> {busy === "extract" ? "Extracting…" : "Extract from technical file"}
          </button>
        )}
      </div>

      <GenerationLoader
        starting={busy === "extract"}
        title="Extracting shared content…"
        note="The AI reads the technical file once; the text is then reused in every document."
        allowBackground={false}
      />

      {error && (
        <div className="alert-box" style={{ margin: "10px 0" }}>
          <AlertTriangle /> {error}
        </div>
      )}

      {(blocks ?? []).map((b) => (
        <div key={b.key} className="shared-block">
          <div className="shared-block-head">
            <div>
              <strong>{b.title}</strong> <span className="muted-note">· {b.source}</span>
              {changed.includes(b.key) && (
                <span className="muted-note" style={{ color: "var(--amber-600)" }}> · technical file changed since your edit</span>
              )}
            </div>
            {b.editable && editing !== b.key && (
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn btn-ghost" style={{ padding: "4px 8px" }} onClick={() => { setEditing(b.key); setDraft(b.content); }}>
                  <Pencil size={14} /> Edit
                </button>
                {b.source.startsWith("Edited") && (
                  <button className="btn btn-ghost" style={{ padding: "4px 8px" }} disabled={busy !== null} onClick={() => reset(b)}>
                    <RotateCcw size={14} /> Reset
                  </button>
                )}
              </div>
            )}
          </div>
          {editing === b.key ? (
            <>
              <textarea className="gen-editor" style={{ minHeight: 140 }} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={20000} />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
                <button className="btn btn-secondary" onClick={() => setEditing(null)} disabled={busy !== null}>Cancel</button>
                <button className="btn btn-primary" disabled={busy !== null || !draft.trim()} onClick={() => run(b.key, () => api.saveContentBlock(productId, b.key, draft))}>
                  <Save /> {busy === b.key ? "Saving…" : "Save for all documents"}
                </button>
              </div>
            </>
          ) : (
            // Safe: markdownToHtml escapes all text before adding tags.
            <div className="md-preview shared-block-body" dangerouslySetInnerHTML={{ __html: markdownToHtml(b.content) }} />
          )}
        </div>
      ))}
    </div>
  );
}
