import { useCallback, useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "theme-mode";
const MEDIA_QUERY = "(prefers-color-scheme: dark)";

function systemPrefersDark() {
  return typeof window !== "undefined" && window.matchMedia(MEDIA_QUERY).matches;
}

/**
 * The saved choice, or — for first-time visitors and anyone who had the old
 * "system" option saved — the device's current preference, picked once.
 */
function readStoredMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    /* storage unavailable — fall back to the device preference */
  }
  return systemPrefersDark() ? "dark" : "light";
}

function applyTheme(theme: ThemeMode) {
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.style.colorScheme = theme;
}

/**
 * Shared light/dark theme controller.
 * - Two modes only: "light" and "dark", saved in localStorage.
 * - Applies data-theme="light|dark" to <html>, which index.css keys off of.
 *
 * The very first paint is handled by the inline script in index.html
 * (so there's no flash of the wrong theme before React hydrates) — this
 * hook just keeps everything in sync afterwards.
 */
export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(readStoredMode);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage unavailable — theme still applies for this session */
    }
  }, []);

  useEffect(() => {
    applyTheme(mode);
  }, [mode]);

  return { mode, resolvedTheme: mode, setMode };
}
