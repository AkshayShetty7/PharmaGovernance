import type { Market } from "./markets.js";

/**
 * Countries / health authorities shown on the country plan of every change.
 *
 * - `aiMarket`: the main AI assessment covers this country (US, EU — full evidence set).
 * - Other countries are assessed in bulk after the main assessment: one AI call for all
 *   of them, using `rules` below; if that call fails, `rules` alone decide.
 * - `liveSource`: a free public API gives live reference data for this country.
 *
 * `rules` are SIMPLIFIED DEMO RULES written from each regulator's published change
 * guidance. They must be validated by regulatory affairs before real use.
 * Add a country here to show it on every change (existing changes get it on next view).
 */
export interface CountryRules {
  /** The regulator guidance the rule is based on. */
  guidance: string;
  /** Change that significantly affects safety/performance or intended use. */
  significant: { impact: "Filing required" | "Notification required"; pathway: string };
  /** Change without significant effect (e.g. same-spec supplier or documentation change). */
  minor: { impact: "Internal action only" | "Notification required"; pathway: string };
  /** What a registration is called there (shown next to registration numbers). */
  registrationLabel: string;
}

export interface CountryDef {
  code: string;
  name: string;
  authority: string;
  aiMarket?: Market;
  liveSource?: "openfda" | "health-canada";
  rules: CountryRules;
}

export const COUNTRIES: CountryDef[] = [
  {
    code: "US", name: "United States", authority: "FDA", aiMarket: "US", liveSource: "openfda",
    rules: {
      guidance: "FDA — Deciding When to Submit a 510(k) for a Change to an Existing Device",
      significant: { impact: "Filing required", pathway: "New 510(k)" },
      minor: { impact: "Internal action only", pathway: "Letter to file" },
      registrationLabel: "510(k) / listing",
    },
  },
  {
    code: "EU", name: "European Union", authority: "EU MDR (notified body)", aiMarket: "EU",
    rules: {
      guidance: "MDR Annex IX 4.10; MDCG 2020-3",
      significant: { impact: "Notification required", pathway: "Notified body notification (MDR Annex IX 4.10)" },
      minor: { impact: "Internal action only", pathway: "Technical documentation update" },
      registrationLabel: "CE certificate / EUDAMED",
    },
  },
  {
    code: "UK", name: "United Kingdom", authority: "MHRA",
    rules: {
      guidance: "UK MDR 2002; MHRA device registration guidance",
      significant: { impact: "Notification required", pathway: "Notify UK Approved Body / conformity body; update MHRA registration" },
      minor: { impact: "Internal action only", pathway: "Technical documentation update" },
      registrationLabel: "MHRA registration",
    },
  },
  {
    code: "CH", name: "Switzerland", authority: "Swissmedic",
    rules: {
      guidance: "Swiss MedDO (aligned with EU MDR)",
      significant: { impact: "Notification required", pathway: "Notified body notification; inform CH-REP" },
      minor: { impact: "Internal action only", pathway: "Technical documentation update" },
      registrationLabel: "Swissdamed registration",
    },
  },
  {
    code: "CA", name: "Canada", authority: "Health Canada", liveSource: "health-canada",
    rules: {
      guidance: "Health Canada — Guidance on significant change of a medical device",
      significant: { impact: "Filing required", pathway: "Medical device licence amendment" },
      minor: { impact: "Internal action only", pathway: "Record in change file" },
      registrationLabel: "MDL licence",
    },
  },
  {
    code: "AU", name: "Australia", authority: "TGA",
    rules: {
      guidance: "TGA — Varying an ARTG entry / notifying changes",
      significant: { impact: "Notification required", pathway: "Notify TGA / request ARTG variation" },
      minor: { impact: "Internal action only", pathway: "Record in change file" },
      registrationLabel: "ARTG entry",
    },
  },
  {
    code: "JP", name: "Japan", authority: "PMDA / MHLW",
    rules: {
      guidance: "PMD Act — partial change approval / minor change notification",
      significant: { impact: "Filing required", pathway: "Partial change application (approval / certification)" },
      minor: { impact: "Internal action only", pathway: "Check whether a minor change notification is needed" },
      registrationLabel: "Shonin / Ninsho",
    },
  },
  {
    code: "BR", name: "Brazil", authority: "ANVISA",
    rules: {
      guidance: "ANVISA — post-registration changes (RDC on medical device registration)",
      significant: { impact: "Filing required", pathway: "Post-registration change petition" },
      minor: { impact: "Internal action only", pathway: "Record in change file" },
      registrationLabel: "ANVISA registration",
    },
  },
  {
    code: "CN", name: "China", authority: "NMPA",
    rules: {
      guidance: "NMPA — registration change of medical devices",
      significant: { impact: "Filing required", pathway: "Registration change application" },
      minor: { impact: "Internal action only", pathway: "Record in change file" },
      registrationLabel: "NMPA registration certificate",
    },
  },
  {
    code: "IN", name: "India", authority: "CDSCO",
    rules: {
      guidance: "Medical Devices Rules 2017 — post-approval changes",
      significant: { impact: "Filing required", pathway: "Post-approval change application" },
      minor: { impact: "Internal action only", pathway: "Record in change file" },
      registrationLabel: "CDSCO licence",
    },
  },
];

export const COUNTRY_CODES = COUNTRIES.map((c) => c.code);

export function countryByCode(code: string): CountryDef | undefined {
  return COUNTRIES.find((c) => c.code === code.toUpperCase());
}

export const IMPACTS = [
  "Filing required",
  "Notification required",
  "Internal action only",
  "Needs RA review",
  "No impact",
  "Not assessed",
] as const;
export type CountryImpact = (typeof IMPACTS)[number];

export const ASSESSMENT_STATUSES = ["Not started", "In progress", "Complete"] as const;
export const ACTION_STATUSES = ["Not started", "In progress", "Complete", "Not needed"] as const;
export const ASSESSMENT_LEVELS = ["High", "Medium", "Low"] as const;
