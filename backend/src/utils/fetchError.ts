/**
 * Node's fetch reports every network problem as just "fetch failed"; the real
 * reason (DNS, refused connection, TLS certificate, timeout…) is in `err.cause`.
 * This turns it into one readable line for logs and audit records.
 */
export function describeFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: unknown }).cause as
    | { code?: string; errno?: string | number; message?: string; errors?: { code?: string; address?: string; message?: string }[] }
    | undefined;
  if (!cause || typeof cause !== "object") return err.message;
  const parts = [
    cause.code ?? (cause.errno != null ? String(cause.errno) : undefined),
    cause.message,
    // Connection attempts to several addresses (IPv4/IPv6) fail as an AggregateError.
    Array.isArray(cause.errors)
      ? cause.errors.map((e) => [e.code, e.address].filter(Boolean).join(" ")).filter(Boolean).join(", ")
      : undefined,
  ].filter((p): p is string => !!p && p !== err.message);
  return parts.length ? `${err.message} (${parts.join(" — ")})` : err.message;
}
