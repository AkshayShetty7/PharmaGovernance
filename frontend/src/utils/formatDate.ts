/**
 * The API sends dates as ISO strings; format them here, in the viewer's own
 * locale and time zone. Older stored reports contain already-formatted text
 * (e.g. "24/09/2026") — anything that isn't a parseable ISO date is shown as-is.
 */
const ISO = /^\d{4}-\d{2}-\d{2}/;

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  if (!ISO.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  if (!ISO.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
