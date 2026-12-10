import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { CircleUserRound, LogOut } from "lucide-react";
import { signOut, useCurrentUser } from "../auth";

/** Sidebar user button. Clicking it opens a small menu with "Log out". */
export function UserMenu({ collapsed }: { collapsed?: boolean }) {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);

  const close = () => setPos(null);
  const toggle = () => {
    if (pos) return close();
    const r = btnRef.current!.getBoundingClientRect();
    setPos({ left: r.right + 10, bottom: window.innerHeight - r.bottom });
  };

  // Close on outside click, Escape, or resize.
  useEffect(() => {
    if (!pos) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        btnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [pos]);

  const logout = () => {
    close();
    signOut();
    navigate("/", { replace: true });
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={"sb-link theme-toggle" + (pos ? " active" : "")}
        onClick={toggle}
        title={collapsed ? "Account" : undefined}
        aria-label="Account"
        aria-haspopup="menu"
        aria-expanded={!!pos}
      >
        <CircleUserRound size={17} />
        {!collapsed && <span>Account</span>}
      </button>
      {pos &&
        createPortal(
          <div ref={menuRef} className="user-menu" role="menu" style={{ left: pos.left, bottom: pos.bottom }}>
            {user && (
              <div className="user-menu-head">
                <span className="sb-avatar">{user.charAt(0).toUpperCase()}</span>
                <span className="user-menu-name">{user}</span>
              </div>
            )}
            <button type="button" role="menuitem" className="user-menu-item danger" onClick={logout}>
              <LogOut size={15} />
              Log out
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
