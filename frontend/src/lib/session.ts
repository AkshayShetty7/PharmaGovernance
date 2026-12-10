/**
 * POC session (demo/test only - not real authentication). The user name chosen at sign-in is kept in the
 * browser so the app can show who is signed in and guard the pages.
 *
 * Kept in sessionStorage: the sign-in lasts for this browser tab (a refresh keeps you signed in), but every
 * fresh start of the app - a new tab or window, or reopening the browser - begins at the login page.
 */
const USER_KEY = "gov.user";

export function getSessionUser(): string | null {
  try {
    return sessionStorage.getItem(USER_KEY);
  } catch {
    return null;
  }
}

export function setSessionUser(name: string): void {
  try {
    sessionStorage.setItem(USER_KEY, name);
  } catch {
    /* storage unavailable - the sign-in just won't survive a refresh */
  }
}

export function clearSessionUser(): void {
  try {
    sessionStorage.removeItem(USER_KEY);
  } catch {
    /* storage unavailable */
  }
}

export const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();