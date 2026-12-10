/**
 * EU MDR (Regulation (EU) 2017/745) text.
 *
 * Where the text comes from, in order (first one that returns the full text wins):
 *  1. EU Publications Office "Cellar" — the official machine-access service for EU law —
 *     consolidated version (all amendments), CELEX config.externalApis.eurLexMdrCelex.
 *  2. The EUR-Lex website, same consolidated version. EUR-Lex often answers automated
 *     requests with a browser check instead of the text, so it's only a fallback.
 *  3. Cellar, original 2017 text (32017R0745) — without later amendments.
 *  4. The stored copy on disk (data/regulations/), saved after the last successful
 *     download or by scripts/refreshMdrText.ts. Labelled "stored copy" in the sources.
 *
 * EU legal texts may be reused with the source acknowledged (Commission Decision 2011/833/EU).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";
import { UpstreamServiceError } from "../utils/errors.js";
import { describeFetchError } from "../utils/fetchError.js";
import { logger } from "../utils/logger.js";
import { markupToText, truncate } from "../utils/markupText.js";

const ORIGINAL_CELEX = "32017R0745";
const DOC_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ARTICLE_CHARS = 5000;
const REQUEST_TIMEOUT_MS = 45_000;
const USER_AGENT = "RegulatoryChangeGovernance/1.0";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_DIR = path.join(__dirname, "..", "data", "regulations");
const STORE_TEXT = path.join(STORE_DIR, "mdr_en.txt");
const STORE_META = path.join(STORE_DIR, "mdr_en.meta.json");

export interface MdrText {
  text: string;
  /** When this text was downloaded (for a stored copy: when it was saved). */
  fetchedAt: string;
  /** CELEX number of the version, e.g. 02017R0745-20260101 (consolidated) or 32017R0745 (original). */
  celex: string;
  /** "cellar" | "eur-lex" = downloaded now; "stored" = the copy on disk. */
  origin: "cellar" | "eur-lex" | "stored";
  /** Short human label used in citations, e.g. "EUR-Lex consolidated 01.01.2026, fetched 2026-10-07". */
  label: string;
}

let cachedDoc: (MdrText & { expires: number }) | null = null;
let inFlight: Promise<MdrText> | null = null;

export interface EurLexArticle {
  citation: string;
  title: string;
  url: string;
  fetchedAt: string;
  text: string;
  /** Which version and where it came from (see MdrText.label). */
  sourceLabel?: string;
  celex?: string;
}

const eurLexUrl = (celex: string, anchor = "") =>
  `https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:${celex}${anchor}`;

/** "02017R0745-20260101" → "consolidated 01.01.2026"; "32017R0745" → "original 2017 text". */
function versionLabel(celex: string): string {
  const m = /^0\d{4}R\d{4}-(\d{4})(\d{2})(\d{2})$/.exec(celex);
  return m ? `consolidated ${m[3]}.${m[2]}.${m[1]}` : "original 2017 text";
}

/** Plain text of the regulation; strips the consolidation markers (▼M5, ►M1 … ◄). */
export function mdrTextFromMarkup(markup: string): string {
  return markupToText(markup)
    .split("\n")
    .map((l) => l.replace(/►[A-Z]\d*\s*/g, "").replace(/\s*◄/g, "").trim())
    .filter((l) => l && !/^▼[A-Z]\d*$/.test(l))
    .join("\n");
}

const looksComplete = (text: string) => /^Article 1$/m.test(text) && /^Article 120$/m.test(text);

/**
 * Saves an MDR file someone downloaded by hand (EUR-Lex page saved from a browser as
 * HTML) as the stored copy. Used by scripts/refreshMdrText.ts <file>.
 */
export async function importStoredMdrText(markup: string, celex: string): Promise<MdrText> {
  const text = mdrTextFromMarkup(markup);
  const articles = (text.match(/^Article \d+[a-z]?$/gm) ?? []).length;
  if (!looksComplete(text))
    throw new Error(`The file doesn't contain the full MDR text (found ${articles} article headings; Article 1 and Article 120 are required).`);
  const fetchedAt = new Date().toISOString();
  const doc: MdrText = {
    text,
    fetchedAt,
    celex,
    origin: "stored",
    label: `EUR-Lex ${versionLabel(celex)}, stored copy saved ${fetchedAt.slice(0, 10)}`,
  };
  await saveStored(doc);
  cachedDoc = { ...doc, expires: Date.now() + DOC_TTL_MS };
  return doc;
}

async function download(url: string, headers: Record<string, string>, who: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, ...headers },
      redirect: "follow",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`${who}: request failed — ${describeFetchError(err)}`);
  }
  // Cellar answers 300 Multiple Choices when a version has several files; take the first document.
  if (res.status === 300) {
    const body = await res.text();
    const next = /href="([^"]+\/DOC_\d+)"/i.exec(body)?.[1];
    if (!next) throw new Error(`${who}: 300 Multiple Choices without a document link`);
    return download(new URL(next, url).toString(), headers, who);
  }
  if (!res.ok) throw new Error(`${who}: ${res.status} ${res.statusText}`);
  const raw = await res.text();
  const text = mdrTextFromMarkup(raw);
  if (!looksComplete(text)) {
    // Say what came back, so the next failure can be diagnosed from the log alone.
    const type = res.headers.get("content-type") ?? "unknown type";
    const sample = text.slice(0, 160).replace(/\s+/g, " ");
    const articles = (text.match(/^Article \d+[a-z]?$/gm) ?? []).length;
    throw new Error(
      `${who}: response did not contain the MDR article text (HTTP ${res.status}, ${type}, ${raw.length} bytes, ` +
        `${articles} article headings, final URL ${res.url}, starts: "${sample}")`,
    );
  }
  return text;
}

/** Cellar content negotiation: the CELEX resource, English, XHTML. */
const fromCellar = (celex: string) =>
  download(
    `${config.externalApis.cellarBaseUrl}/resource/celex/${encodeURIComponent(celex)}`,
    { Accept: "application/xhtml+xml, text/html;q=0.9", "Accept-Language": "eng" },
    `Cellar ${celex}`,
  );

const fromEurLex = (celex: string) =>
  download(
    `${config.externalApis.eurLexBaseUrl}/legal-content/EN/TXT/HTML/?uri=CELEX:${celex}`,
    { Accept: "text/html", "Accept-Language": "en" },
    `EUR-Lex ${celex}`,
  );

async function readStored(): Promise<MdrText | null> {
  try {
    const [text, metaRaw] = await Promise.all([readFile(STORE_TEXT, "utf8"), readFile(STORE_META, "utf8")]);
    const meta = JSON.parse(metaRaw) as { fetchedAt: string; celex: string };
    if (!looksComplete(text)) return null;
    return {
      text,
      fetchedAt: meta.fetchedAt,
      celex: meta.celex,
      origin: "stored",
      label: `EUR-Lex ${versionLabel(meta.celex)}, stored copy saved ${meta.fetchedAt.slice(0, 10)}`,
    };
  } catch {
    return null;
  }
}

async function saveStored(doc: MdrText): Promise<void> {
  try {
    await mkdir(STORE_DIR, { recursive: true });
    await writeFile(STORE_TEXT, doc.text, "utf8");
    await writeFile(STORE_META, JSON.stringify({ fetchedAt: doc.fetchedAt, celex: doc.celex, origin: doc.origin }, null, 2), "utf8");
  } catch (err) {
    logger.warn("MDR text: could not save the stored copy", { error: String(err) });
  }
}

/** Downloads the MDR text (sources 1–3 above). Throws with every attempt's reason when all fail. */
export async function downloadMdrText(): Promise<MdrText> {
  const celex = config.externalApis.eurLexMdrCelex;
  const attempts: [MdrText["origin"], string, () => Promise<string>][] = [
    ["cellar", celex, () => fromCellar(celex)],
    ["eur-lex", celex, () => fromEurLex(celex)],
    ...(celex !== ORIGINAL_CELEX
      ? ([["cellar", ORIGINAL_CELEX, () => fromCellar(ORIGINAL_CELEX)]] as [MdrText["origin"], string, () => Promise<string>][])
      : []),
  ];
  const errors: string[] = [];
  for (const [origin, c, run] of attempts) {
    try {
      const text = await run();
      const fetchedAt = new Date().toISOString();
      return {
        text,
        fetchedAt,
        celex: c,
        origin,
        label: `EUR-Lex ${versionLabel(c)}, fetched ${fetchedAt.slice(0, 10)}${origin === "cellar" ? " via EU Publications Office" : ""}`,
      };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new UpstreamServiceError("EUR-Lex", errors.join(" | "));
}

/** Downloads the MDR text now and overwrites the stored copy (scripts/refreshMdrText.ts). */
export async function refreshStoredMdrText(): Promise<MdrText> {
  const doc = await downloadMdrText();
  await saveStored(doc);
  cachedDoc = { ...doc, expires: Date.now() + DOC_TTL_MS };
  return doc;
}

/** The MDR text: live download (cached 24 h), else the stored copy. */
export async function getMdrText(): Promise<MdrText> {
  if (cachedDoc && cachedDoc.expires > Date.now()) return cachedDoc;
  // Articles and annex sections are requested in parallel: share one download.
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const doc = await downloadMdrText();
      cachedDoc = { ...doc, expires: Date.now() + DOC_TTL_MS };
      await saveStored(doc);
      return doc;
    } catch (err) {
      const stored = await readStored();
      if (!stored) throw err;
      logger.warn("MDR text: live download failed, using the stored copy", {
        error: err instanceof Error ? err.message : String(err),
        storedCopy: stored.label,
      });
      // Retry the live download after an hour rather than on every request.
      cachedDoc = { ...stored, expires: Date.now() + 60 * 60 * 1000 };
      return stored;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

function extractArticle(
  fullText: string,
  articleNo: string,
): { title: string; body: string } | null {
  const lines = fullText.split("\n");
  const start = lines.findIndex((l) => l.trim() === `Article ${articleNo}`);
  if (start === -1) return null;

  const body: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    // "Article 10a" etc. are articles added by amendments in the consolidated text.
    if (/^(Article \d+[a-z]?|ANNEX [IVXLC]+)$/.test(line)) break;
    body.push(line);
  }
  const [title = "", ...rest] = body;
  return { title, body: rest.join("\n") };
}

export async function getMdrArticles(
  articleNumbers: string[],
): Promise<EurLexArticle[]> {
  const { text, fetchedAt, celex, label } = await getMdrText();
  const articles: EurLexArticle[] = [];
  for (const no of articleNumbers) {
    const found = extractArticle(text, no);
    if (!found) continue;
    articles.push({
      citation: `Regulation (EU) 2017/745, Article ${no}`,
      title: found.title,
      url: eurLexUrl(celex, `#art_${no}`),
      fetchedAt,
      text: truncate(found.body, MAX_ARTICLE_CHARS),
      sourceLabel: label,
      celex,
    });
  }
  return articles;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NUMBERED = /^(\d+(?:\.\d+)*)\.(?:\s|$)/;

function extractAnnexSection(
  fullText: string,
  annex: string,
  section: string,
): { annexTitle: string; body: string } | null {
  const lines = fullText.split("\n").map((l) => l.trim());
  const start = lines.findIndex((l) => l === `ANNEX ${annex}`);
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && /^ANNEX [IVXLC]+$/.test(l));
  if (end === -1) end = lines.length;

  const sec = section.replace(/\.$/, "");
  const head = new RegExp(`^${escapeRe(sec)}\\.(?:\\s|$)`);
  const from = lines.findIndex((l, i) => i > start && i < end && head.test(l));
  if (from === -1) return null;

  const body: string[] = [lines[from]];
  for (let i = from + 1; i < end; i++) {
    const m = NUMBERED.exec(lines[i]);
    if (m && !m[1].startsWith(`${sec}.`)) break;
    if (/^CHAPTER [IVXLC]+$/.test(lines[i])) break;
    body.push(lines[i]);
  }
  return { annexTitle: lines[start + 1] ?? "", body: body.join("\n") };
}

function parseAnnexRef(ref: string): { annex: string; section: string } | null {
  const [annex, section] = ref.split(":").map((s) => s.trim());
  if (!annex || !section) return null;
  return { annex: annex.toUpperCase(), section: section.replace(/\.$/, "") };
}

export function annexCitation(ref: string): string | null {
  const p = parseAnnexRef(ref);
  return p
    ? `Regulation (EU) 2017/745, Annex ${p.annex} Section ${p.section}`
    : null;
}

export async function getMdrAnnexSections(
  refs: string[],
): Promise<EurLexArticle[]> {
  const { text, fetchedAt, celex, label } = await getMdrText();
  const out: EurLexArticle[] = [];
  for (const ref of refs) {
    const p = parseAnnexRef(ref);
    if (!p) continue;
    const found = extractAnnexSection(text, p.annex, p.section);
    if (!found) continue;
    out.push({
      citation: annexCitation(ref)!,
      title: found.annexTitle,
      url: eurLexUrl(celex, `#anx_${p.annex}`),
      fetchedAt,
      text: truncate(found.body, MAX_ARTICLE_CHARS),
      sourceLabel: label,
      celex,
    });
  }
  return out;
}

export function defaultMdrAnnexSections(): string[] {
  return config.externalApis.eurLexMdrAnnexSections.length
    ? config.externalApis.eurLexMdrAnnexSections
    : ["IX:2.4", "IX:4.10"];
}

export function defaultMdrArticles(): string[] {
  return config.externalApis.eurLexMdrArticles.length
    ? config.externalApis.eurLexMdrArticles
    : ["120", "52", "51", "10"];
}
