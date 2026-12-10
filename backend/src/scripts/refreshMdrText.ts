/**
 * Saves the EU MDR (Regulation (EU) 2017/745) stored copy used when the live download
 * fails (src/data/regulations/mdr_en.txt + mdr_en.meta.json). No database or AI needed.
 *
 *   npx tsx src/scripts/refreshMdrText.ts
 *       downloads it now (Cellar / EUR-Lex) and prints why each source failed if none works
 *
 *   npx tsx src/scripts/refreshMdrText.ts <saved-page.html> [CELEX]
 *       imports a page you saved from a browser, e.g. open
 *       https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02017R0745-20260101
 *       and use "Save as… → Webpage, HTML only". CELEX defaults to EUR_LEX_MDR_CELEX.
 */
import { readFile } from "node:fs/promises";
import { config } from "../config.js";
import { importStoredMdrText, refreshStoredMdrText, type MdrText } from "../repository/eurLexRepository.js";

const [file, celexArg] = process.argv.slice(2);

const run: Promise<MdrText> = file
  ? readFile(file, "utf8").then((html) => importStoredMdrText(html, celexArg || config.externalApis.eurLexMdrCelex))
  : refreshStoredMdrText();

run
  .then((doc) => {
    const articles = (doc.text.match(/^Article \d+[a-z]?$/gm) ?? []).length;
    console.log(`Saved MDR text: ${doc.label} — CELEX ${doc.celex}, ${articles} articles, ${doc.text.length.toLocaleString()} characters.`);
  })
  .catch((err) => {
    console.error("Could not save the MDR text:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
