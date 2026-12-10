import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Info } from "lucide-react";

/**
 * In-app replacement for window.confirm / window.alert: a centred dialog box
 * that matches the app's theme (light/dark).
 *
 *   if (await confirmDialog({ title: "Delete CHG-1009?", message: "…", confirmLabel: "Delete", danger: true })) …
 *   await alertDialog({ title: "Could not delete", message: err.message });
 *
 * Mount <DialogHost /> once (done in App.tsx).
 */

interface DialogRequest {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** alert = one button only */
  kind: "confirm" | "alert";
  resolve: (ok: boolean) => void;
}

let open: ((req: DialogRequest) => void) | null = null;

export function confirmDialog(opts: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    // Host not mounted (shouldn't happen): fall back to the browser dialog.
    if (!open) return resolve(window.confirm([opts.title, opts.message].filter(Boolean).join("\n\n")));
    open({ ...opts, kind: "confirm", resolve });
  });
}

export function alertDialog(opts: { title: string; message?: string }): Promise<void> {
  return new Promise((resolve) => {
    if (!open) {
      window.alert([opts.title, opts.message].filter(Boolean).join("\n\n"));
      return resolve();
    }
    open({ ...opts, kind: "alert", confirmLabel: "OK", resolve: () => resolve() });
  });
}

export function DialogHost() {
  const [req, setReq] = useState<DialogRequest | null>(null);
  const confirmBtn = useRef<HTMLButtonElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    open = (r) => setReq(r);
    return () => {
      open = null;
    };
  }, []);

  const close = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
  };

  useEffect(() => {
    if (!req) return;
    // Destructive actions focus Cancel, so Enter doesn't delete by accident.
    (req.danger ? cancelBtn : confirmBtn).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req]);

  if (!req) return null;
  const Icon = req.danger ? AlertTriangle : Info;

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div className="dialog-box" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <div className="dialog-head">
          <span className={"dialog-icon" + (req.danger ? " danger" : "")}>
            <Icon size={18} />
          </span>
          <div id="dialog-title" className="dialog-title">{req.title}</div>
        </div>
        {req.message && <div className="dialog-message">{req.message}</div>}
        <div className="dialog-actions">
          {req.kind === "confirm" && (
            <button ref={cancelBtn} className="btn btn-secondary" onClick={() => close(false)}>
              {req.cancelLabel ?? "Cancel"}
            </button>
          )}
          <button
            ref={confirmBtn}
            className={"btn " + (req.danger ? "btn-danger" : "btn-primary")}
            onClick={() => close(true)}
          >
            {req.confirmLabel ?? "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
