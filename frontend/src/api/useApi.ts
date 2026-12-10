import { useCallback, useEffect, useState, type DependencyList } from "react";
import { ApiError } from "./client";
import { peek, remember } from "./cache";

export interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** HTTP status of the failed request (0 = network error), null when there's no error. */
  errorStatus: number | null;
  reload: () => void;
}

/**
 * Runs `fetcher` on mount and whenever `deps` change; ignores stale responses.
 *
 * Results are cached in memory per fetcher + deps: when you come back to a page you
 * already opened, the cached data shows immediately (no loader) and is refreshed in
 * the background. While the deps have changed and nothing is cached for the new ones,
 * `loading` is true and `data` is null — so a view never shows the previous item's data.
 */
export function useApi<T>(fetcher: () => Promise<T>, deps: DependencyList = []): ApiState<T> {
  const key = JSON.stringify(deps);
  const cacheKey = `useApi:${fetcher.toString()}:${key}`;
  const [result, setResult] = useState<{ key: string; data: T } | null>(() => {
    const hit = peek<T>(cacheKey);
    return hit === undefined ? null : { key, data: hit };
  });
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fetcher, deps);

  useEffect(() => {
    let cancelled = false;
    // Show what we already have for these deps while refreshing.
    const hit = peek<T>(cacheKey);
    if (hit !== undefined) setResult((r) => (r?.key === key ? r : { key, data: hit }));
    setPending(true);
    setError(null);
    setErrorStatus(null);
    run()
      .then((d) => {
        remember(cacheKey, d);
        if (!cancelled) setResult({ key, data: d });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Request failed");
        setErrorStatus(e instanceof ApiError ? e.status : null);
      })
      .finally(() => !cancelled && setPending(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, tick, key]);

  const fresh = result?.key === key;
  return {
    data: fresh ? result!.data : null,
    // A background refresh of data already on screen is not "loading".
    loading: !fresh && !error && pending ? true : !fresh && !error,
    error: fresh ? null : error,
    errorStatus: error && !fresh ? errorStatus : null,
    reload: () => setTick((t) => t + 1),
  };
}
