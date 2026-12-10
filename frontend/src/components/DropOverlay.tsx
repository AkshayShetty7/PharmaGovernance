import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { UploadCloud } from "lucide-react";

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

/**
 * Full-screen "Drop files to upload" overlay. Appears while files are dragged anywhere over the
 * window and hands the DataTransfer to `onDrop` (so folders can be read too). Mount it on a page
 * that accepts files; it does nothing while `disabled`.
 */
export default function DropOverlay({
  onDrop,
  disabled,
  title = "Drop files to upload",
  hint,
}: {
  onDrop: (dt: DataTransfer) => void;
  disabled?: boolean;
  title?: ReactNode;
  hint?: ReactNode;
}) {
  const [active, setActive] = useState(false);
  const depth = useRef(0);
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  }, [onDrop]);

  useEffect(() => {
    if (disabled) return;
    const enter = (e: DragEvent) => {
      // A dialog is open (it has its own drop zone) — leave the drag to it.
      if (!hasFiles(e) || document.querySelector(".dialog-backdrop")) return;
      e.preventDefault();
      depth.current += 1;
      setActive(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // allow dropping
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      // Left the last nested element, or the pointer left the window.
      const outside = e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight;
      if (depth.current === 0 || outside) {
        depth.current = 0;
        setActive(false);
      }
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      const handled = e.defaultPrevented || !depth.current; // a drop zone / dialog already took it
      e.preventDefault(); // never let the browser open the dropped file instead
      if (handled) {
        depth.current = 0;
        setActive(false);
        return;
      }
      depth.current = 0;
      setActive(false);
      if (e.dataTransfer) onDropRef.current(e.dataTransfer);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      depth.current = 0;
    };
  }, [disabled]);

  if (!active || disabled) return null;
  return createPortal(
    <div className="drop-overlay" aria-hidden>
      <div className="drop-overlay-box">
        <span className="drop-overlay-icon">
          <UploadCloud size={34} />
        </span>
        <div className="drop-overlay-title">{title}</div>
        {hint && <div className="drop-overlay-hint">{hint}</div>}
      </div>
    </div>,
    document.body,
  );
}
