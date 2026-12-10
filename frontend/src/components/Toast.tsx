import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type ToastKind = "success" | "error" | "info";
export interface ToastInput {
  title: ReactNode;
  text?: ReactNode;
  kind?: ToastKind;
  /** ms before it disappears (hovering pauses it). Default 4500; errors 7000. */
  duration?: number;
}
interface ToastItem extends Required<Pick<ToastInput, "kind" | "duration">> {
  id: number;
  title: ReactNode;
  text?: ReactNode;
  leaving: boolean;
}

type ToastFn = ((t: ToastInput) => void) & {
  success: (title: ReactNode, text?: ReactNode) => void;
  error: (title: ReactNode, text?: ReactNode) => void;
  info: (title: ReactNode, text?: ReactNode) => void;
};

const ToastContext = createContext<ToastFn | null>(null);
const MAX = 4;
const ICON = { success: CheckCircle2, error: AlertTriangle, info: Info };

/** Small slide-in messages in the bottom-right corner. Wrap the app once; call `useToast()` anywhere. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, { timer: ReturnType<typeof setTimeout>; left: number; started: number }>());

  const remove = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t.timer);
    timers.current.delete(id);
    setItems((all) => all.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setItems((all) => all.filter((x) => x.id !== id)), 200);
  }, []);

  const schedule = useCallback(
    (id: number, ms: number) => {
      timers.current.set(id, { timer: setTimeout(() => remove(id), ms), left: ms, started: Date.now() });
    },
    [remove],
  );

  const push = useCallback(
    (t: ToastInput) => {
      const kind = t.kind ?? "info";
      const duration = t.duration ?? (kind === "error" ? 7000 : 4500);
      const id = nextId.current++;
      setItems((all) => [...all.slice(-(MAX - 1)), { id, kind, duration, title: t.title, text: t.text, leaving: false }]);
      schedule(id, duration);
    },
    [schedule],
  );

  const pause = (id: number) => {
    const t = timers.current.get(id);
    if (!t) return;
    clearTimeout(t.timer);
    t.left = Math.max(800, t.left - (Date.now() - t.started));
  };
  const resume = (id: number) => {
    const t = timers.current.get(id);
    if (t) schedule(id, t.left);
  };

  const api = useMemo(() => {
    const fn = ((t: ToastInput) => push(t)) as ToastFn;
    fn.success = (title, text) => push({ kind: "success", title, text });
    fn.error = (title, text) => push({ kind: "error", title, text });
    fn.info = (title, text) => push({ kind: "info", title, text });
    return fn;
  }, [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="toast-stack" aria-live="polite" aria-atomic="false">
          {items.map((t) => {
            const Icon = ICON[t.kind];
            return (
              <div
                key={t.id}
                className={`toast ${t.kind}${t.leaving ? " leaving" : ""}`}
                role={t.kind === "error" ? "alert" : "status"}
                onMouseEnter={() => pause(t.id)}
                onMouseLeave={() => resume(t.id)}
              >
                <Icon size={18} className="toast-icon" />
                <div className="toast-body">
                  <div className="toast-title">{t.title}</div>
                  {t.text && <div className="toast-text">{t.text}</div>}
                </div>
                <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => remove(t.id)}>
                  <X size={15} />
                </button>
                <span className={`toast-timer toast-icon`} style={{ animationDuration: `${t.duration}ms` }} />
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

/** `toast.success("Report saved")`, `toast.error("Couldn't save", details)`, or `toast({ title, text, kind })`. */
export function useToast(): ToastFn {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
