export type SourceKind =
  | "regulation"
  | "guidance"
  | "fda-record"
  | "product-document"
  | "product-data"
  | "change-document";

export interface Source {
  id: string;
  kind: SourceKind;
  title: string;
  excerpt?: string;
  url?: string;
  market?: "US" | "EU";
}

const EXCERPT = 400;
const clip = (s: string | undefined | null, n = EXCERPT) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

const FDA_510K_URL = (k: string) =>
  `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID=${encodeURIComponent(k)}`;
const FDA_PMA_URL = (p: string) =>
  `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpma/pma.cfm?id=${encodeURIComponent(p)}`;
const FDA_CLASS_URL = (code: string) =>
  `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfPCD/classification.cfm?ID=${encodeURIComponent(code)}`;

export class SourceRegistry {
  private list: Source[] = [];
  private byKey = new Map<string, string>();

  add(key: string, s: Omit<Source, "id">): string {
    const existing = this.byKey.get(key);
    if (existing) return existing;
    const id = `S${this.list.length + 1}`;
    this.list.push({ id, ...s });
    this.byKey.set(key, id);
    return id;
  }

  idFor(key: string): string | undefined {
    return this.byKey.get(key);
  }

  all(): Source[] {
    return this.list;
  }

  promptIndex(): string {
    if (!this.list.length) return "No sources.";
    return this.list.map((s) => `[${s.id}] (${s.kind}) ${s.title}`).join("\n");
  }
}

interface Facts {
  openFDA?: any;
  ecfr?: any;
  eurLex?: any;
}

export function buildSources(input: {
  regulatoryFacts: Facts;
  guidanceChunks: { id: string; sourceDoc: string; chunkText: string }[];
  productDocChunks: {
    documentId: string;
    fileName: string;
    docType: string;
    chunkText: string;
  }[];
  bomLines: number;
  certificates: {
    certType: string;
    certNumber: string | null;
    authority: string | null;
  }[];
  changeDocuments: { fileName: string; text: string }[];
  productName: string;
}): SourceRegistry {
  const r = new SourceRegistry();
  const { openFDA, ecfr, eurLex } = input.regulatoryFacts;

  if (ecfr?.ok) {
    for (const s of ecfr.sections ?? []) {
      r.add(`ecfr:${s.citation}`, {
        kind: "regulation",
        market: "US",
        title: `${s.citation} (eCFR, as of ${s.asOf})`,
        url: s.url,
        excerpt: clip(s.text),
      });
    }
  }
  if (eurLex?.ok) {
    for (const a of eurLex.articles ?? []) {
      r.add(`mdr:${a.citation}`, {
        kind: "regulation",
        market: "EU",
        title: `${a.citation}${a.title ? ` — ${a.title}` : ""}`,
        url: a.url,
        excerpt: clip(a.text),
      });
    }
  }
  if (openFDA?.ok) {
    for (const c of (openFDA.classification?.results ?? []).slice(0, 2)) {
      r.add(`fda-class:${c.product_code}`, {
        kind: "fda-record",
        market: "US",
        title: `FDA classification ${c.product_code} — ${c.device_name}, Class ${c.device_class}, 21 CFR ${c.regulation_number}`,
        url: FDA_CLASS_URL(c.product_code),
      });
    }
    for (const k of (openFDA.submissions?.results ?? []).slice(0, 3)) {
      if (!k.k_number) continue;
      r.add(`510k:${k.k_number}`, {
        kind: "fda-record",
        market: "US",
        title:
          `510(k) ${k.k_number} — ${k.device_name} (${k.decision_description ?? k.decision_code ?? "decision"} ${k.decision_date ?? ""})`.trim(),
        url: FDA_510K_URL(k.k_number),
      });
    }
    for (const p of (openFDA.pma?.results ?? []).slice(0, 3)) {
      if (!p.pma_number) continue;
      const id = `${p.pma_number}${p.supplement_number ?? ""}`;
      r.add(`pma:${id}`, {
        kind: "fda-record",
        market: "US",
        title: `PMA ${p.pma_number}${p.supplement_number ? ` ${p.supplement_number}` : ""} — ${p.trade_name ?? ""} (${p.decision_date ?? ""})`,
        url: FDA_PMA_URL(id),
        excerpt: clip(
          [p.supplement_reason, p.ao_statement].filter(Boolean).join(" — "),
        ),
      });
    }
  }
  for (const g of input.guidanceChunks) {
    const market = /mdcg/i.test(g.sourceDoc) ? "EU" : "US";
    r.add(`guid:${g.id}`, {
      kind: "guidance",
      market,
      title: `Guidance — ${g.sourceDoc.replace(/-/g, " ")}`,
      excerpt: clip(g.chunkText),
    });
  }
  if (input.bomLines) {
    r.add("bom", {
      kind: "product-data",
      title: `${input.productName} — bill of materials (${input.bomLines} lines)`,
    });
  }
  if (input.certificates.length) {
    r.add("certs", {
      kind: "product-data",
      title: `${input.productName} — certificates on file`,
      excerpt: clip(
        input.certificates
          .map((c) =>
            [c.certType, c.certNumber, c.authority].filter(Boolean).join(" "),
          )
          .join("; "),
      ),
    });
  }
  input.productDocChunks.forEach((p, i) => {
    r.add(`pdoc:${p.documentId}:${i}`, {
      kind: "product-document",
      title: `${p.fileName} (${p.docType})`,
      excerpt: clip(p.chunkText),
    });
  });
  for (const d of input.changeDocuments) {
    r.add(`cdoc:${d.fileName}`, {
      kind: "change-document",
      title: `Attached: ${d.fileName}`,
      excerpt: clip(d.text),
    });
  }
  return r;
}

export function collectCitedIds(value: unknown, known: Set<string>): string[] {
  const seen: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      for (const m of v.matchAll(/\[(S\d+(?:\s*,\s*S\d+)*)\]/g)) {
        for (const id of m[1].split(/\s*,\s*/))
          if (known.has(id) && !seen.includes(id)) seen.push(id);
      }
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  return seen;
}
