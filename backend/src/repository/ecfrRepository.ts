import { config } from "../config.js";
import { UpstreamServiceError } from "../utils/errors.js";
import { describeFetchError } from "../utils/fetchError.js";
import { logger } from "../utils/logger.js";
import { markupToText, truncate } from "../utils/markupText.js";

const DATE_TTL_MS = 6 * 60 * 60 * 1000;
const TEXT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SECTION_CHARS = 6000;
const REQUEST_TIMEOUT_MS = 20_000;

let cachedDates: { value: string[]; expires: number } | null = null;
const sectionCache = new Map<string, { value: EcfrSection; expires: number }>();

export interface EcfrSection {
  citation: string;
  asOf: string;
  url: string;
  text: string;
}

export interface EcfrSectionError {
  section: string;
  error: string;
}

async function get(url: string, accept: string): Promise<Response> {
  try {
    return await fetch(url, {
      headers: {
        Accept: accept,
        "User-Agent": "RegulatoryChangeGovernance/1.0",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new UpstreamServiceError(
      "eCFR",
      `request failed for ${url}: ${describeFetchError(err)}`,
    );
  }
}

async function getTitle21Dates(): Promise<string[]> {
  if (cachedDates && cachedDates.expires > Date.now()) return cachedDates.value;

  const res = await get(
    `${config.externalApis.ecfrBaseUrl}/api/versioner/v1/titles.json`,
    "application/json",
  );
  if (!res.ok)
    throw new UpstreamServiceError(
      "eCFR",
      `titles.json: ${res.status} ${res.statusText}`,
    );
  const body = (await res.json()) as {
    titles: {
      number: number;
      up_to_date_as_of: string | null;
      latest_issue_date: string | null;
    }[];
  };
  const t21 = body.titles.find((t) => t.number === 21);
  const dates = [
    ...new Set(
      [t21?.up_to_date_as_of, t21?.latest_issue_date].filter(
        (d): d is string => !!d,
      ),
    ),
  ];
  if (!dates.length)
    throw new UpstreamServiceError("eCFR", "Title 21 issue date not available");
  cachedDates = { value: dates, expires: Date.now() + DATE_TTL_MS };
  return dates;
}

async function fetchVersioned(section: string, date: string): Promise<string> {
  const part = section.split(".")[0];
  const url =
    `${config.externalApis.ecfrBaseUrl}/api/versioner/v1/full/${date}/title-21.xml` +
    `?part=${encodeURIComponent(part)}&section=${encodeURIComponent(section)}`;
  const res = await get(url, "application/xml");
  if (!res.ok)
    throw new UpstreamServiceError(
      "eCFR",
      `versioner ${date}: ${res.status} ${res.statusText}`,
    );
  return markupToText(await res.text());
}

async function fetchRendered(section: string): Promise<string> {
  const part = section.split(".")[0];
  const url =
    `${config.externalApis.ecfrBaseUrl}/api/renderer/v1/content/enhanced/current/title-21` +
    `?part=${encodeURIComponent(part)}&section=${encodeURIComponent(section)}`;
  const res = await get(url, "text/html");
  if (!res.ok)
    throw new UpstreamServiceError(
      "eCFR",
      `renderer: ${res.status} ${res.statusText}`,
    );
  return markupToText(await res.text());
}

async function getTitle21Section(section: string): Promise<EcfrSection> {
  const hit = sectionCache.get(section);
  if (hit && hit.expires > Date.now()) return hit.value;

  const attempts: string[] = [];
  let text = "";
  let asOf = "current";

  try {
    for (const date of await getTitle21Dates()) {
      try {
        text = await fetchVersioned(section, date);
        if (text) {
          asOf = date;
          break;
        }
        attempts.push(`versioner ${date}: empty response`);
      } catch (err) {
        attempts.push(err instanceof Error ? err.message : String(err));
      }
    }
  } catch (err) {
    attempts.push(err instanceof Error ? err.message : String(err));
  }

  if (!text) {
    try {
      text = await fetchRendered(section);
      if (!text) attempts.push("renderer: empty response");
    } catch (err) {
      attempts.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (!text) {
    throw new UpstreamServiceError(
      "eCFR",
      `21 CFR ${section} not retrieved — ${attempts.join("; ")}`,
    );
  }

  const result: EcfrSection = {
    citation: `21 CFR ${section}`,
    asOf,
    url: `https://www.ecfr.gov/current/title-21/section-${section}`,
    text: truncate(text, MAX_SECTION_CHARS),
  };
  sectionCache.set(section, {
    value: result,
    expires: Date.now() + TEXT_TTL_MS,
  });
  return result;
}

export async function getTitle21Sections(
  sections: string[],
): Promise<{ sections: EcfrSection[]; errors: EcfrSectionError[] }> {
  const settled = await Promise.allSettled(sections.map(getTitle21Section));
  const ok: EcfrSection[] = [];
  const errors: EcfrSectionError[] = [];
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") ok.push(r.value);
    else
      errors.push({
        section: sections[i],
        error: r.reason instanceof Error ? r.reason.message : String(r.reason),
      });
  });
  if (errors.length)
    logger.warn("eCFR: some sections could not be retrieved", { errors });
  return { sections: ok, errors };
}

export const QMSR_SECTIONS = ["820.10", "820.35", "820.45"];

export function sectionsForRiskClass(
  riskClass: string,
  classificationRegulations: string[] = [],
): string[] {
  const isClassIII = /\b(iii|3)\b/i.test(riskClass);
  const base = isClassIII ? ["807.81", "814.39"] : ["807.81"];
  const regs = classificationRegulations
    .map((r) => String(r).trim())
    .filter((r) => /^\d{3,4}\.\d+$/.test(r));
  return [
    ...new Set([
      ...regs,
      ...base,
      ...QMSR_SECTIONS,
      ...config.externalApis.ecfrSections,
    ]),
  ];
}
