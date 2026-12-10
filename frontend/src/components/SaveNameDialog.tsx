import { useEffect, useRef, useState } from "react";
import { Save } from "lucide-react";

const NAME_KEY = "compliance-saved-by";

function lastName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * Asks for the person's name (and an optional note) before a report is saved.
 * The last name entered is pre-filled for convenience.
 */
export default function SaveNameDialog({
  open,
  busy,
  error,
  onCancel,
  onSave,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (name: string, notes: string) => void;
}) {
  const [name, setName] = useState(lastName);
  const [notes, setNotes] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setNotes("");
    setTimeout(() => input.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const submit = () => {
    const n = name.trim();
    if (!n || busy) return;
    try {
      localStorage.setItem(NAME_KEY, n);
    } catch {
      /* storage unavailable — fine */
    }
    onSave(n, notes.trim());
  };

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="dialog-box" role="dialog" aria-modal="true" aria-labelledby="save-name-title">
        <div className="dialog-head">
          <span className="dialog-icon">
            <Save size={18} />
          </span>
          <div id="save-name-title" className="dialog-title">Save validation report</div>
        </div>
        <div className="dialog-message" style={{ marginBottom: 12 }}>
          Your name is stored with the report as the person who saved it.
        </div>
        <div className="field">
          <div className="field-label">
            Your name <span className="req">*</span>
          </div>
          <input
            ref={input}
            type="text"
            value={name}
            maxLength={120}
            placeholder="e.g. Danish Meraj"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
        </div>
        <div className="field">
          <div className="field-label">Note (optional)</div>
          <textarea value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} style={{ minHeight: 70 }} />
        </div>
        {error && <div className="alert-box">{error}</div>}
        <div className="dialog-actions">
          <button className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy || !name.trim()}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
