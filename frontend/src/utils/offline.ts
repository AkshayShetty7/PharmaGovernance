/**
 * App-wide "backend unreachable" signal. When a page can't reach the server, LoadState
 * reports it here and Layout replaces the whole page with one centred offline screen
 * (no half-rendered filters, search boxes or cards).
 */
export const OFFLINE_EVENT = "app:backend-offline";

export const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:4000";

export function isOfflineError(message: string | null | undefined): boolean {
  return Boolean(message) && /can't reach the server|failed to fetch|network/i.test(message!);
}

export function reportOffline(): void {
  window.dispatchEvent(new Event(OFFLINE_EVENT));
}

/** True when the backend answers its health check. */
export async function backendReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/health`, { cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}
