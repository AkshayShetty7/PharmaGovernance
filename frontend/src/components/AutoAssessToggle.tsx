import { useEffect, useState } from "react";
import { api, type PlmSettings } from "../api/client";

/**
 * "Start the AI assessment automatically when a PLM change notice arrives."
 * Off by default: RA reviews the notice and clicks "Start assessment".
 */
export default function AutoAssessToggle({ compact }: { compact?: boolean }) {
  const [settings, setSettings] = useState<PlmSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getPlmSettings().then(setSettings).catch((e) => setError(e instanceof Error ? e.message : "Couldn't load settings."));
  }, []);

  const toggle = async () => {
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      setSettings(await api.updatePlmSettings(!settings.autoAssess));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the setting.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="switch-row">
        <input type="checkbox" checked={settings?.autoAssess ?? false} disabled={!settings || busy} onChange={toggle} />
        <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
        <span className="switch-label">Auto-assess new change notices</span>
      </label>
      {!compact && (
        <div className="muted-note" style={{ marginTop: 6 }}>
          {settings?.autoAssess
            ? "On: the AI assessment starts as soon as a notice arrives and its product is recognised."
            : "Off: new notices wait in the PLM Inbox until someone clicks “Start assessment”."}
        </div>
      )}
      {error && <div className="muted-note" style={{ color: "var(--red-600)", marginTop: 4 }}>{error}</div>}
    </div>
  );
}
