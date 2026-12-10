/**
 * Small in-memory cache for GET results, so a tab you've already opened shows
 * straight away when you come back (the data is then refreshed in the background).
 * Lives only while the browser tab is open; nothing is stored on disk.
 */
const store = new Map<string, unknown>();
const MAX_ENTRIES = 200;

export function peek<T>(key: string): T | undefined {
  return store.get(key) as T | undefined;
}

export function remember<T>(key: string, value: T): T {
  if (store.has(key)) store.delete(key); // keep most-recent last
  store.set(key, value);
  if (store.size > MAX_ENTRIES) store.delete(store.keys().next().value as string);
  return value;
}

/** Drops cached entries whose key contains `fragment` (e.g. a change id after it was changed). */
export function forget(fragment: string): void {
  for (const k of [...store.keys()]) if (k.includes(fragment)) store.delete(k);
}
