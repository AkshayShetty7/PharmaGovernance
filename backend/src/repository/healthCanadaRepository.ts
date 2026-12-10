import { config } from "../config.js";

const TTL_MS = 12 * 60 * 60 * 1000;
const cache = new Map<
  string,
  { at: number; value: HealthCanadaLicenceLookup }
>();

export interface HealthCanadaLicence {
  licenceNo: number | string;
  name: string;
  riskClass: number | string | null;
  firstIssued: string | null;
  licenceType: string | null;
}

export interface HealthCanadaLicenceLookup {
  query: string;
  total: number;
  commonRiskClass: string | null;
  licences: HealthCanadaLicence[];
  url: string;
  fetchedAt: string;
}

const ROMAN: Record<string, string> = {
  "1": "I",
  "2": "II",
  "3": "III",
  "4": "IV",
};

export function genericDeviceTerm(productName: string): string {
  return productName
    .replace(/\([^)]*\)/g, " ")
    .replace(/\S*\d\S*/g, " ") // model numbers such as CM-220, v2.1
    .replace(/[^A-Za-z\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function searchActiveLicences(
  term: string,
): Promise<HealthCanadaLicenceLookup> {
  const query = term.trim();
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const url =
    `${config.externalApis.healthCanadaBaseUrl}/api/medical-devices/licence/` +
    `?licence_name=${encodeURIComponent(query)}&state=active&lang=en&type=json`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    headers: { Accept: "application/json" },
  });
  if (!res.ok)
    throw new Error(`Health Canada MDALL ${res.status} ${res.statusText}`);
  const body: unknown = await res.json().catch(() => []);
  const rows: any[] = Array.isArray(body)
    ? body
    : body && typeof body === "object"
      ? [body]
      : [];

  const licences = rows
    .filter((r) => r && r.original_licence_no != null)
    .map((r) => ({
      licenceNo: r.original_licence_no,
      name: String(r.licence_name ?? ""),
      riskClass: r.appl_risk_class ?? null,
      firstIssued: r.first_licence_status_dt ?? null,
      licenceType: r.licence_type_desc ?? null,
    }))
    .sort((a, b) =>
      String(b.firstIssued ?? "").localeCompare(String(a.firstIssued ?? "")),
    );

  const counts = new Map<string, number>();
  for (const l of licences) {
    if (l.riskClass == null) continue;
    const k = String(l.riskClass);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  const value: HealthCanadaLicenceLookup = {
    query,
    total: licences.length,
    commonRiskClass: top ? `Class ${ROMAN[top] ?? top}` : null,
    licences: licences.slice(0, 5),
    url,
    fetchedAt: new Date().toISOString(),
  };
  cache.set(key, { at: Date.now(), value });
  return value;
}
