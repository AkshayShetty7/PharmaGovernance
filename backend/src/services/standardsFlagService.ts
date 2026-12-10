import type { StandardsFlag } from "../types.js";

const STANDARD_KEYWORDS: { standard: string; keywords: string[] }[] = [
  {
    standard: "IEC 60601",
    keywords: [
      "power supply",
      "voltage",
      "electrical safety",
      "battery",
      "charger",
      "current",
    ],
  },
  {
    standard: "IEC 62304",
    keywords: [
      "firmware",
      "software",
      "algorithm",
      "source code",
      "embedded software",
    ],
  },
  {
    standard: "ISO 13485",
    keywords: [
      "quality management",
      "qms",
      "supplier qualification",
      "design control",
    ],
  },
  {
    standard: "ISO 14971",
    keywords: ["risk management", "risk assessment", "hazard analysis"],
  },
  {
    standard: "IEC 62366",
    keywords: ["usability", "user interface", "human factors"],
  },
];

export function detectStandardsFlags(
  changeDescription: string,
): StandardsFlag[] {
  const lower = changeDescription.toLowerCase();
  const flags: StandardsFlag[] = [];

  for (const { standard, keywords } of STANDARD_KEYWORDS) {
    const matched = keywords.find((kw) => lower.includes(kw));
    if (matched) {
      flags.push({
        standard,
        reason: `Change description mentions "${matched}", which is governed by ${standard}. Clause text was not supplied to the model — confirm against the licensed standard.`,
      });
    }
  }

  return flags;
}
