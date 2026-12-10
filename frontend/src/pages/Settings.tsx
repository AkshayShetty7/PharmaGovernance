import { Sun, Moon } from "lucide-react";
import PageHeader from "../components/PageHeader";
import AutoAssessToggle from "../components/AutoAssessToggle";
import { useTheme, type ThemeMode } from "../hooks/useTheme";

const themeOptions: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
  { mode: "light", label: "Light", icon: Sun },
  { mode: "dark", label: "Dark", icon: Moon },
];

export default function Settings() {
  const { mode, setMode } = useTheme();

  return (
    <div>
      <PageHeader breadcrumb="Settings" title="Settings" subtitle="Appearance, integrations and account details." />

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title" style={{ marginBottom: 4 }}>Appearance</div>
        <div style={{ fontSize: 12.5, color: "var(--ink-500)", marginBottom: 14 }}>
          Choose how the app looks: light or dark.
        </div>
        <div className="view-toggle" role="radiogroup" aria-label="Theme">
          {themeOptions.map(({ mode: m, label, icon: Icon }) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={"view-toggle-btn" + (mode === m ? " active" : "")}
              style={{ border: "none", cursor: "pointer", fontFamily: "inherit" }}
              onClick={() => setMode(m)}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title" style={{ marginBottom: 4 }}>PLM integration</div>
        <div style={{ fontSize: 12.5, color: "var(--ink-500)", marginBottom: 14 }}>
          Change notices come from PLM (Windchill demo feed for now) into the PLM Inbox. Other PLM systems can post
          notices to <span className="mono">POST /api/plm/change-notices</span> with the <span className="mono">X-PLM-Token</span> header.
        </div>
        <AutoAssessToggle />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-title" style={{ marginBottom: 4 }}>Account</div>
        <div className="kv-list" style={{ marginTop: 12 }}>
          {/* Populate from the identity provider once authentication is added. */}
          <div className="kv-row"><span className="kv-label">Name</span><span className="kv-value">—</span></div>
          <div className="kv-row"><span className="kv-label">Role</span><span className="kv-value">—</span></div>
          <div className="kv-row"><span className="kv-label">Email</span><span className="kv-value">—</span></div>
          <div style={{ fontSize: 12.5, color: "var(--ink-400)", marginTop: 8 }}>
            Authentication isn't configured yet, so there's no signed-in account to show.
          </div>
        </div>
      </div>
    </div>
  );
}