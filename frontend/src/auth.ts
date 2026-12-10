import { useSyncExternalStore } from "react";

/**
 * Client-side DEMO session.
 *
 * NOTE: the app has no identity provider yet. Sign-in accepts any user name with the
 * demo password below and only controls whether the UI is shown. It is NOT a security
 * boundary — the backend API is not protected by it. When real authentication is added,
 * replace `signIn()` with the IdP login, `signOut()` with its logout / token revocation,
 * and derive the user from the real session.
 */
const KEY = "auth-user";
export const DEMO_PASSWORD = "1234";
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function emit() {
  listeners.forEach((l) => l());
}

/** Returns an error message, or null when signed in. */
export function signIn(username: string, password: string): string | null {
  const name = username.trim();
  if (!name || !password) return "Enter your user name and password.";
  if (password !== DEMO_PASSWORD) return "Incorrect user name or password.";
  try {
    localStorage.setItem(KEY, name);
  } catch {
    return "Your browser blocked storage, so the session can't be kept.";
  }
  emit();
  return null;
}

/** DEMO SSO: signs in straight away. Replace with the IdP redirect when SSO is configured. */
export function signInWithSso(): string | null {
  try {
    localStorage.setItem(KEY, "SSO user");
  } catch {
    return "Your browser blocked storage, so the session can't be kept.";
  }
  emit();
  return null;
}

export function signOut() {
  try {
    sessionStorage.clear(); // per-user UI state
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === KEY && l(); // sign in/out across tabs
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

/** The signed-in user name, or null when signed out. */
export function useCurrentUser() {
  return useSyncExternalStore(subscribe, read, () => null);
}
