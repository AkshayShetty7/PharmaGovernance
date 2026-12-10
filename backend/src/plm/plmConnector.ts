import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface PlmAffectedItem {
  partNumber: string;
  name?: string | null;
  fromRevision?: string | null;
  toRevision?: string | null;
  change?: string | null;
}

export interface PlmNoticeInput {
  externalId: string;
  title: string;
  description: string;
  reason?: string | null;
  category?: string | null;
  plmState?: string | null;
  requestedBy?: string | null;
  needDate?: string | null; // YYYY-MM-DD
  affectedItems: PlmAffectedItem[];
  raw?: unknown;
}

export interface PlmConnector {
  /** Stored on each notice, e.g. "mock-windchill". */
  source: string;
  label: string;
  fetchChangeNotices(): Promise<PlmNoticeInput[]>;
}

interface WindchillEnum {
  Value?: string;
  Display?: string;
}

interface WindchillChangeNotice {
  Number: string;
  Name: string;
  Description?: string;
  ChangeReason?: string;
  Category?: WindchillEnum | string;
  State?: WindchillEnum | string;
  NeedDate?: string;
  CreatedBy?: string;
  AffectedObjects?: {
    Number: string;
    Name?: string;
    Revision?: string;
    ResultingRevision?: string;
    ChangeDescription?: string;
  }[];
}

const display = (v: WindchillEnum | string | undefined) =>
  typeof v === "string" ? v : (v?.Display ?? v?.Value ?? null);

export function mapWindchillChangeNotice(
  n: WindchillChangeNotice,
): PlmNoticeInput {
  return {
    externalId: n.Number,
    title: n.Name,
    description: n.Description ?? "",
    reason: n.ChangeReason ?? null,
    category: display(n.Category),
    plmState: display(n.State),
    requestedBy: n.CreatedBy ?? null,
    needDate: n.NeedDate ? n.NeedDate.slice(0, 10) : null,
    affectedItems: (n.AffectedObjects ?? []).map((o) => ({
      partNumber: o.Number,
      name: o.Name ?? null,
      fromRevision: o.Revision ?? null,
      toRevision: o.ResultingRevision ?? null,
      change: o.ChangeDescription ?? null,
    })),
    raw: n,
  };
}

// --- Mock Windchill (demo) ----------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOCK_FILE = path.join(
  __dirname,
  "..",
  "data",
  "seeds",
  "mock_windchill_change_notices.json",
);

export const mockWindchillConnector: PlmConnector = {
  source: "mock-windchill",
  label: "Windchill (demo feed)",
  async fetchChangeNotices() {
    const text = await readFile(MOCK_FILE, "utf8").catch(() => {
      throw new Error(`Mock Windchill feed not found at ${MOCK_FILE}`);
    });
    const body = JSON.parse(text) as { value?: WindchillChangeNotice[] };
    return (body.value ?? []).map(mapWindchillChangeNotice);
  },
};

export function activePlmConnector(): PlmConnector {
  return mockWindchillConnector;
}

export const SOURCE_LABELS: Record<string, string> = {
  "mock-windchill": "Windchill (demo feed)",
  windchill: "Windchill",
  webhook: "PLM intake API",
};
