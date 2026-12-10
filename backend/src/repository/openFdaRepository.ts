import { config } from "../config.js";
import { UpstreamServiceError } from "../utils/errors.js";
import { describeFetchError } from "../utils/fetchError.js";

async function getJson(url: string): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    throw new UpstreamServiceError(
      "openFDA",
      `request failed for ${url}: ${describeFetchError(err)}`,
    );
  }
  if (!res.ok) {
    if (res.status === 404) return { results: [] };
    const body = (await res.text().catch(() => ""))
      .replace(/\s+/g, " ")
      .slice(0, 200);
    throw new UpstreamServiceError(
      "openFDA",
      `${res.status} ${res.statusText}${body ? ` — ${body}` : ""}`,
    );
  }
  return res.json();
}

async function search510k(productName: string) {
  const url = `${config.externalApis.openFdaBaseUrl}/device/510k.json?search=device_name:"${encodeURIComponent(
    productName,
  )}"&limit=5&sort=decision_date:desc`;
  return getJson(url);
}

export async function searchRecalls(productName: string) {
  const url = `${config.externalApis.openFdaBaseUrl}/device/recall.json?search=product_description:"${encodeURIComponent(
    productName,
  )}"&limit=5&sort=event_date_initiated:desc`; // device/recall has no recall_initiation_date (sorting on it → 500)
  return getJson(url);
}

export async function searchUdi(productName: string, modelNumber?: string) {
  const terms = [`brand_name:"${encodeURIComponent(productName)}"`];
  if (modelNumber) {
    terms.push(`version_or_model_number:"${encodeURIComponent(modelNumber)}"`);
  }
  const url = `${config.externalApis.openFdaBaseUrl}/device/udi.json?search=${terms.join("+AND+")}&limit=5`;
  const result = await getJson(url);
  if (modelNumber && (!result.results || result.results.length === 0)) {
    return searchUdi(productName);
  }
  return result;
}

const q = (field: string, value: string) =>
  `${field}:"${encodeURIComponent(value)}"`;
const base = () => config.externalApis.openFdaBaseUrl;

export function parseSubmissionNumbers(raw: string | null | undefined): {
  k: string[];
  p: string[];
} {
  const ids = (raw ?? "").toUpperCase().match(/\b[KP]\d{6}\b/g) ?? [];
  const unique = [...new Set(ids)];
  return {
    k: unique.filter((i) => i.startsWith("K")),
    p: unique.filter((i) => i.startsWith("P")),
  };
}

export async function searchClassificationForProduct(
  productName: string,
  productCode?: string | null,
) {
  const search = productCode
    ? q("product_code", productCode)
    : q("device_name", productName);
  const data = await getJson(
    `${base()}/device/classification.json?search=${search}&limit=5`,
  );
  return {
    ...data,
    results: (data.results ?? []).map((r: any) => ({
      product_code: r.product_code,
      device_name: r.device_name,
      device_class: r.device_class,
      regulation_number: r.regulation_number,
      medical_specialty_description: r.medical_specialty_description,
      review_panel: r.review_panel,
      submission_type_id: r.submission_type_id,
      implant_flag: r.implant_flag,
      life_sustain_support_flag: r.life_sustain_support_flag,
      gmp_exempt_flag: r.gmp_exempt_flag,
      third_party_flag: r.third_party_flag,
      definition: r.definition,
    })),
  };
}

export async function search510kForProduct(
  productName: string,
  kNumbers: string[],
) {
  const data = kNumbers.length
    ? await getJson(
        `${base()}/device/510k.json?search=${kNumbers.map((k) => q("k_number", k)).join("+")}&limit=${Math.min(kNumbers.length * 2, 20)}`,
      )
    : await search510k(productName);
  return {
    ...data,
    results: (data.results ?? []).map((r: any) => ({
      k_number: r.k_number,
      device_name: r.device_name,
      applicant: r.applicant,
      product_code: r.product_code,
      date_received: r.date_received,
      decision_date: r.decision_date,
      decision_code: r.decision_code,
      decision_description: r.decision_description,
      clearance_type: r.clearance_type,
      statement_or_summary: r.statement_or_summary,
      device_class: r.openfda?.device_class,
      regulation_number: r.openfda?.regulation_number,
    })),
  };
}

export async function searchPma(productName: string, pNumbers: string[]) {
  const search = pNumbers.length
    ? pNumbers.map((p) => q("pma_number", p)).join("+")
    : q("trade_name", productName);
  const data = await getJson(
    `${base()}/device/pma.json?search=${search}&limit=25&sort=decision_date:desc`,
  );
  return {
    ...data,
    results: (data.results ?? []).map((r: any) => ({
      pma_number: r.pma_number,
      supplement_number: r.supplement_number,
      supplement_type: r.supplement_type,
      supplement_reason: r.supplement_reason,
      decision_date: r.decision_date,
      decision_code: r.decision_code,
      ao_statement: r.ao_statement,
      trade_name: r.trade_name,
      generic_name: r.generic_name,
      product_code: r.product_code,
      applicant: r.applicant,
    })),
  };
}

export async function searchRegistrationListing(
  productName: string,
  opts: { kNumbers: string[]; pNumbers: string[]; productCode?: string | null },
) {
  let search: string;
  if (opts.kNumbers.length || opts.pNumbers.length) {
    search = [
      ...opts.kNumbers.map((k) => q("k_number", k)),
      ...opts.pNumbers.map((p) => q("pma_number", p)),
    ].join("+");
  } else if (opts.productCode) {
    search = q("products.product_code", opts.productCode);
  } else {
    search = q("proprietary_name", productName);
  }
  const data = await getJson(
    `${base()}/device/registrationlisting.json?search=${search}&limit=5`,
  );
  return {
    ...data,
    results: (data.results ?? []).map(stripRegistrationContacts),
  };
}

function stripRegistrationContacts(r: any) {
  const reg = r.registration ?? {};
  return {
    proprietary_name: r.proprietary_name,
    establishment_type: r.establishment_type,
    k_number: r.k_number,
    pma_number: r.pma_number,
    products: r.products,
    registration: {
      registration_number: reg.registration_number,
      fei_number: reg.fei_number,
      status_code: reg.status_code,
      reg_expiry_date_year: reg.reg_expiry_date_year,
      name: reg.name,
      city: reg.city,
      iso_country_code: reg.iso_country_code,
      owner_operator: reg.owner_operator
        ? {
            firm_name: reg.owner_operator.firm_name,
            owner_operator_number: reg.owner_operator.owner_operator_number,
          }
        : undefined,
    },
  };
}

// --- 510(k) review time (used by the country plan) --------------------------

export interface FdaReviewTime {
  productCode: string;
  medianDays: number;
  minDays: number;
  maxDays: number;
  sampleSize: number;
  from: string;
  to: string;
  url: string;
  fetchedAt: string;
}

const reviewTimeCache = new Map<
  string,
  { at: number; value: FdaReviewTime | null }
>();
const REVIEW_TIME_TTL_MS = 12 * 60 * 60 * 1000;

export async function getReviewTimeForProductCode(
  productCode: string,
): Promise<FdaReviewTime | null> {
  const code = productCode.trim().toUpperCase();
  const hit = reviewTimeCache.get(code);
  if (hit && Date.now() - hit.at < REVIEW_TIME_TTL_MS) return hit.value;

  const url = `${base()}/device/510k.json?search=${q("product_code", code)}&sort=decision_date:desc&limit=100`;
  const data = await getJson(url);
  const samples = (data.results ?? [])
    .map((r: any) => {
      const received = Date.parse(r.date_received);
      const decided = Date.parse(r.decision_date);
      if (Number.isNaN(received) || Number.isNaN(decided) || decided < received)
        return null;
      return {
        days: Math.round((decided - received) / 86_400_000),
        decided: String(r.decision_date),
      };
    })
    .filter(
      (
        s: { days: number; decided: string } | null,
      ): s is { days: number; decided: string } => s !== null,
    );

  let value: FdaReviewTime | null = null;
  if (samples.length) {
    const days = samples
      .map((s: { days: number }) => s.days)
      .sort((a: number, b: number) => a - b);
    const mid = Math.floor(days.length / 2);
    const median =
      days.length % 2 ? days[mid] : Math.round((days[mid - 1] + days[mid]) / 2);
    const dates = samples.map((s: { decided: string }) => s.decided).sort();
    value = {
      productCode: code,
      medianDays: median,
      minDays: days[0],
      maxDays: days[days.length - 1],
      sampleSize: days.length,
      from: dates[0],
      to: dates[dates.length - 1],
      url, // the openFDA query used, so the figure can be re-checked
      fetchedAt: new Date().toISOString(),
    };
  }
  reviewTimeCache.set(code, { at: Date.now(), value });
  return value;
}

// --- Adverse events (MAUDE) for the CER / PMS / PSUR documents ---------------

export interface AdverseEventSummary {
  productCode: string;
  byEventType: { type: string; count: number }[];
  total: number;
  topProblems: { problem: string; count: number }[];
  from: string; // YYYY-MM-DD
  to: string;
  url: string;
  fetchedAt: string;
}

const eventCache = new Map<
  string,
  { at: number; value: AdverseEventSummary | null }
>();

export async function getAdverseEventSummary(
  productCode: string,
  years = 5,
): Promise<AdverseEventSummary | null> {
  const code = productCode.trim().toUpperCase();
  const cacheKey = `${code}:${years}`;
  const hit = eventCache.get(cacheKey);
  if (hit && Date.now() - hit.at < REVIEW_TIME_TTL_MS) return hit.value;

  const to = new Date();
  const from = new Date(to);
  from.setUTCFullYear(from.getUTCFullYear() - years);
  const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const search = `${q("device.device_report_product_code", code)}+AND+date_received:[${ymd(from)}+TO+${ymd(to)}]`;
  const typesUrl = `${base()}/device/event.json?search=${search}&count=event_type.exact`;
  const problemsUrl = `${base()}/device/event.json?search=${search}&count=product_problems.exact&limit=5`;

  const [types, problems] = await Promise.all([
    getJson(typesUrl),
    getJson(problemsUrl).catch(() => ({ results: [] })),
  ]);
  const byEventType = (
    (types.results ?? []) as { term: string; count: number }[]
  ).map((r) => ({ type: r.term, count: r.count }));
  const total = byEventType.reduce((n, r) => n + r.count, 0);

  const value: AdverseEventSummary | null = total
    ? {
        productCode: code,
        byEventType,
        total,
        topProblems: (
          (problems.results ?? []) as { term: string; count: number }[]
        )
          .slice(0, 5)
          .map((r) => ({ problem: r.term, count: r.count })),
        from: from.toISOString().slice(0, 10),
        to: to.toISOString().slice(0, 10),
        url: typesUrl,
        fetchedAt: new Date().toISOString(),
      }
    : null;
  eventCache.set(cacheKey, { at: Date.now(), value });
  return value;
}
