import { Moon, Sun } from "lucide-react";
import { useTheme } from "../hooks/useTheme";

const label = {
  light: "Light theme — click for dark",
  dark: "Dark theme — click for light",
};

/** Small toggle for the sidebar. Switches between light and dark. */
export function ThemeToggle({ collapsed }: { collapsed?: boolean }) {
  const { mode, setMode } = useTheme();
  const Icon = mode === "dark" ? Moon : Sun;

  return (
    <button
      type="button"
      className="sb-link theme-toggle"
      onClick={() => setMode(mode === "dark" ? "light" : "dark")}
      title={collapsed ? label[mode] : undefined}
      aria-label={label[mode]}
    >
      <Icon size={17} />
      {!collapsed && <span>{mode === "dark" ? "Dark" : "Light"}</span>}
    </button>
  );
}
