import { useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  FileText,
  Boxes,
  BarChart3,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Trash2,
  ShieldCheck,
  Library,
  ChevronDown,
  ChevronRight,
  MessageSquareReply,
  type LucideIcon,
} from "lucide-react";
import { api } from "../api/client";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";
import BrandLogo from "./BrandLogo";
import { alertDialog, confirmDialog } from "./ConfirmDialog";
import type { ChangeRequestSummary } from "../data/types";

type Match = (p: string) => boolean;
interface NavChild {
  to: string;
  label: string;
  match: Match;
}
interface NavGroup {
  key: string;
  label: string;
  icon: LucideIcon;
  children: NavChild[];
}
interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  match: Match;
}
type NavEntry = NavGroup | NavItem;
const isGroup = (e: NavEntry): e is NavGroup => "children" in e;

/**
 * Sidebar navigation. Related pages sit in a collapsible group; a group opens by itself
 * when one of its pages is open. With the sidebar collapsed to icons, a group's icon
 * goes to its first page.
 */
const nav: NavEntry[] = [
  {
    key: "compliance",
    label: "Compliance Validation",
    icon: ShieldCheck,
    children: [
      {
        to: "/compliance",
        label: "New validation",
        match: (p) => p.startsWith("/compliance") && !p.startsWith("/compliance/records"),
      },
      { to: "/compliance/records", label: "Records", match: (p) => p.startsWith("/compliance/records") },
    ],
  },
  {
    key: "change-requests",
    label: "Change Requests",
    icon: FileText,
    children: [
      // Individual change requests are highlighted in "Recent" below.
      { to: "/change-requests/new", label: "New change request", match: (p) => p === "/change-requests/new" },
      { to: "/change-requests", label: "All change requests", match: (p) => p === "/change-requests" },
      { to: "/plm-inbox", label: "PLM Inbox", match: (p) => p.startsWith("/plm-inbox") },
      { to: "/documents", label: "Documents", match: (p) => p.startsWith("/documents") },
    ],
  },
  {
    key: "regulator-queries",
    label: "Regulatory Responses",
    icon: MessageSquareReply,
    children: [
      {
        to: "/regulator-queries",
        label: "New response",
        match: (p) => p.startsWith("/regulator-queries") && !p.startsWith("/regulator-queries/records"),
      },
      {
        to: "/regulator-queries/records",
        label: "Saved responses",
        match: (p) => p.startsWith("/regulator-queries/records"),
      },
    ],
  },
  {
    key: "knowledge",
    label: "Compliance Assistant",
    icon: Library,
    children: [
      { to: "/assistant", label: "AI Assistant", match: (p) => p.startsWith("/assistant") },
      { to: "/knowledge", label: "Knowledge Base", match: (p) => p.startsWith("/knowledge") },
    ],
  },
  {
    to: "/products",
    label: "Devices",
    icon: Boxes,
    match: (p) => p.startsWith("/products"),
  },
  {
    to: "/reports",
    label: "Reports",
    icon: BarChart3,
    // Certification detail / reassessment pages are opened from Reports → Certification Tracking.
    match: (p) => p.startsWith("/reports") || p.startsWith("/certifications"),
  },
];

const RECENT_COUNT = 15;
const COLLAPSE_KEY = "sidebar-collapsed";
const RECENT_KEY = "sidebar-recent-open";
const GROUPS_KEY = "sidebar-open-groups";

/** Groups the user opened or closed (remembered); others follow the current page. */
function readGroups(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

/** "Recent" change requests start closed; the user's choice is remembered. */
function readRecentOpen() {
  try {
    return localStorage.getItem(RECENT_KEY) === "1";
  } catch {
    return false;
  }
}

export default function Sidebar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [recent, setRecent] = useState<ChangeRequestSummary[]>([]);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [recentOpen, setRecentOpen] = useState(readRecentOpen);
  const [groups, setGroups] = useState(readGroups);

  // Opening a page inside a closed group opens that group.
  useEffect(() => {
    const active = nav.find((e) => isGroup(e) && e.children.some((c) => c.match(pathname))) as NavGroup | undefined;
    if (active && groups[active.key] === false) setGroups((g) => ({ ...g, [active.key]: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const isOpen = (g: NavGroup) => groups[g.key] ?? g.children.some((c) => c.match(pathname));
  const toggleGroup = (g: NavGroup) =>
    setGroups((all) => {
      const next = { ...all, [g.key]: !(all[g.key] ?? g.children.some((c) => c.match(pathname))) };
      try {
        localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable — just don't persist */
      }
      return next;
    });

  const toggleRecent = () =>
    setRecentOpen((o) => {
      try {
        localStorage.setItem(RECENT_KEY, o ? "0" : "1");
      } catch {
        /* storage unavailable — just don't persist */
      }
      return !o;
    });

  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* storage unavailable — just don't persist */
      }
      return !c;
    });

  // Collapsed sidebar: show a styled tooltip (instead of the browser's default one)
  // next to whichever icon is hovered. The element's `title` is parked in data-tip
  // while hovered so the native tooltip doesn't also appear.
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  // Hide the tooltip whenever the sidebar opens or closes (its button moves / disappears).
  useEffect(() => setTip(null), [collapsed]);
  useEffect(() => setTip(null), [pathname]);
  const tipTarget = (e: ReactMouseEvent) =>
    (e.target as HTMLElement).closest<HTMLElement>("[title], [data-tip]");
  const onTipOver = (e: ReactMouseEvent) => {
    const el = tipTarget(e);
    if (!el) return;
    // Expanded: labels are visible, so only controls marked data-tip-always get the styled tooltip.
    if (!collapsed && !el.hasAttribute("data-tip-always")) return;
    const title = el.getAttribute("title");
    if (title) {
      el.dataset.tip = title;
      el.removeAttribute("title");
    }
    const text = el.dataset.tip;
    if (!text) return;
    const r = el.getBoundingClientRect();
    setTip({ text, top: r.top + r.height / 2, left: r.right + 12 });
  };
  const onTipOut = (e: ReactMouseEvent) => {
    const el = tipTarget(e);
    if (!el || el.contains(e.relatedTarget as Node | null)) return;
    if (el.dataset.tip) {
      el.setAttribute("title", el.dataset.tip);
      delete el.dataset.tip;
    }
    setTip(null);
  };

  // Refresh history when navigating (e.g. right after a new request is analysed).
  // Only loaded while the "Recent" section is open.
  useEffect(() => {
    if (!recentOpen) return;
    api
      .listChangeRequests()
      .then((rows) => setRecent(rows.slice(0, RECENT_COUNT)))
      .catch(() => setRecent([]));
  }, [pathname, reloadTick, recentOpen]);

  const activeChangeId = decodeURIComponent(
    pathname.match(/^\/change-requests\/([^/]+)/)?.[1] ?? "",
  );

  const remove = async (c: ChangeRequestSummary) => {
    const label = `${c.id} — ${c.product.replace(/\s*\(Demo\)/, "")} (${c.changeType})`;
    const ok = await confirmDialog({
      title: `Delete ${label}?`,
      message: "It will be removed from the app. The record and its audit trail are kept for compliance.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    setDeleting(c.id);
    try {
      await api.deleteChangeRequest(c.id);
      setRecent((r) => r.filter((x) => x.id !== c.id));
      if (activeChangeId === c.id) navigate("/change-requests/new");
      else setReloadTick((t) => t + 1);
    } catch (err) {
      await alertDialog({ title: "Could not delete", message: err instanceof Error ? err.message : undefined });
    } finally {
      setDeleting(null);
    }
  };

  return (
    <aside
      className={"sidebar" + (collapsed ? " collapsed" : "")}
      style={!collapsed ? { width: "260px", minWidth: "260px" } : undefined}
      onMouseOver={onTipOver}
      onMouseOut={onTipOut}
    >
      <div className="sb-top">
        {collapsed ? (
          // Collapsed: the logo stays visible; hovering it reveals the "expand" control.
          <button
            type="button"
            className="sb-logo-btn"
            onClick={toggle}
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <span className="sb-logo">
              <BrandLogo size={30} />
            </span>
            <span className="sb-logo-expand" aria-hidden>
              <PanelLeftOpen size={18} />
            </span>
          </button>
        ) : (
          <>
            <div
              className="sb-brand"
              onClick={() => navigate("/")}
              role="button"
              tabIndex={0}
            >
              <span className="sb-logo">
                <BrandLogo size={30} />
              </span>
              <span
                className="sb-brand-name"
                title="Regulatory Affairs"
                style={{ fontSize: 13.5, whiteSpace: "nowrap" }}
              >
                Regulatory Affairs
              </span>
            </div>
            <button
              className="sb-icon-btn"
              onClick={toggle}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              data-tip-always
            >
              <PanelLeftClose size={18} />
            </button>
          </>
        )}
      </div>

      <nav className="sb-nav">
        {nav.map((entry) => {
          if (!isGroup(entry)) {
            const { to, label, icon: Icon, match } = entry;
            return (
              <NavLink
                key={to}
                to={to}
                title={collapsed ? label : undefined} // label is already visible when expanded
                className={() => "sb-link" + (match(pathname) ? " active" : "")}
              >
                <Icon size={17} />
                {!collapsed && <span>{label}</span>}
              </NavLink>
            );
          }
          const { key, label, icon: Icon, children } = entry;
          const childActive = children.some((c) => c.match(pathname));
          if (collapsed) {
            // Icons only: no room for a dropdown — go to the group's first page.
            return (
              <NavLink
                key={key}
                to={children[0].to}
                title={label}
                className={() => "sb-link" + (childActive ? " active" : "")}
              >
                <Icon size={17} />
              </NavLink>
            );
          }
          const open = isOpen(entry);
          return (
            <div key={key} className="sb-group">
              <button
                type="button"
                className={"sb-link sb-group-head" + (childActive && !open ? " active" : "")}
                aria-expanded={open}
                aria-controls={`sb-group-${key}`}
                onClick={() => toggleGroup(entry)}
              >
                <Icon size={17} />
                <span>{label}</span>
                <ChevronRight size={15} className={"sb-group-chev" + (open ? " open" : "")} />
              </button>
              <div id={`sb-group-${key}`} className={"sb-group-body" + (open ? " open" : "")}>
                <div className="sb-group-inner">
                  {children.map((c) => (
                    <NavLink
                      key={c.to}
                      to={c.to}
                      tabIndex={open ? undefined : -1}
                      className={() => "sb-sublink" + (c.match(pathname) ? " active" : "")}
                    >
                      {c.label}
                    </NavLink>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="sb-history">
          <button
            type="button"
            className="sb-section-label sb-section-toggle"
            onClick={toggleRecent}
            aria-expanded={recentOpen}
          >
            {recentOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            Recent
          </button>
          {!recentOpen ? null : recent.length === 0 ? (
            <div className="sb-empty">No change requests yet</div>
          ) : (
            recent.map((c) => (
              <NavLink
                key={c.id}
                to={`/change-requests/${encodeURIComponent(c.id)}`}
                className={
                  "sb-history-item" +
                  (activeChangeId === c.id ? " active" : "") +
                  (deleting === c.id ? " deleting" : "")
                }
              >
                <span className={"sb-risk " + (c.risk ?? "").toLowerCase()} />
                <span className="sb-history-text">
                  {c.product.replace(/\s*\(Demo\)/, "")} — {c.changeType}
                  <span className="sb-history-id">{c.id}</span>
                </span>
                <button
                  type="button"
                  className="sb-delete"
                  aria-label={`Delete ${c.id}`}
                  title="Delete"
                  disabled={deleting === c.id}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    remove(c);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </NavLink>
            ))
          )}
        </div>
      )}
      {collapsed && <div style={{ flex: 1 }} />}

      <div className="sb-bottom">
        <ThemeToggle collapsed={collapsed} />
        <NavLink
          to="/settings"
          className={({ isActive }) => "sb-link" + (isActive ? " active" : "")}
          title={collapsed ? "Settings" : undefined} // label is visible when expanded
        >
          <Settings size={17} />
          {!collapsed && <span>Settings</span>}
        </NavLink>
        <UserMenu collapsed={collapsed} />
      </div>
      {tip &&
        createPortal(
          <div className="sb-tooltip" role="tooltip" style={{ top: tip.top, left: tip.left }}>
            {tip.text}
          </div>,
          document.body,
        )}
    </aside>
  );
}