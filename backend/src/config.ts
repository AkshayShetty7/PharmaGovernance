import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

function csv(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  env: optional("NODE_ENV", "development"),
  port: Number(optional("PORT", "4000")),
  corsOrigin: optional("CORS_ORIGIN", "http://localhost:5173"),
  guidanceAutoSync: optional("GUIDANCE_AUTO_SYNC", "true") === "true",
  trustProxy: optional("TRUST_PROXY", "false") === "true",

  // POC sign-in: any user name, one shared demo password. NOT real authentication - demo/test use only.
  poc: {
    password: optional("POC_PASSWORD", "1234"),
  },

  db: {
    connectionString: process.env.DATABASE_URL || undefined,
    host: optional("PGHOST", "localhost"),
    port: Number(optional("PGPORT", "5432")),
    database: optional("PGDATABASE", "governance"),
    user: optional("PGUSER", "app_user"),
    password: optional("PGPASSWORD", ""),
    ssl: optional("PGSSL", "false") === "true",
  },

  openai: {
    apiKey: process.env.OPENAI_API_KEY ?? "",
    chatModel: optional("OPENAI_CHAT_MODEL", "gpt-4.1"),
    embeddingModel: optional(
      "OPENAI_EMBEDDING_MODEL",
      "text-embedding-3-small",
    ),
  },

  azureOpenai: {
    endpoint: process.env.AZURE_OPENAI_ENDPOINT ?? "",
    apiKey: process.env.AZURE_OPENAI_API_KEY ?? "",
    apiVersion: optional("AZURE_OPENAI_API_VERSION", "2024-10-21"),
    chatDeployment: optional("AZURE_OPENAI_LLM_DEPLOYMENT", "gpt-4.1"),
    // Must be a 1536-dimension model (text-embedding-3-small or text-embedding-ada-002)
    // to match the VECTOR(1536) columns.
    embeddingDeployment: process.env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT ?? "",
  },

  plm: {
    // Shared secret a PLM system must send (X-PLM-Token header) to POST change notices.
    // Empty = the intake endpoint is switched off.
    webhookToken: process.env.PLM_WEBHOOK_TOKEN ?? "",
  },

  externalApis: {
    openFdaBaseUrl: optional("OPENFDA_BASE_URL", "https://api.fda.gov"),
    eurLexBaseUrl: optional("EUR_LEX_BASE_URL", "https://eur-lex.europa.eu"),
    // EU Publications Office (Cellar) — machine access to EU law; EUR-Lex's website
    // answers automated requests with a browser check instead of the text.
    cellarBaseUrl: optional("CELLAR_BASE_URL", "http://publications.europa.eu"),
    // MDR version to fetch: the consolidated text (all amendments) by CELEX number.
    // 02017R0745-20260101 = consolidated 1 Jan 2026 (incl. Regulation (EU) 2025/2457).
    // Update when a newer consolidation is published.
    eurLexMdrCelex: optional("EUR_LEX_MDR_CELEX", "02017R0745-20260101"),
    ecfrBaseUrl: optional("ECFR_BASE_URL", "https://www.ecfr.gov"),
    // Health Canada Medical Devices Active Licence Listing (public, no key).
    healthCanadaBaseUrl: optional("HEALTH_CANADA_BASE_URL", "https://health-products.canada.ca"),
    ecfrSections: csv(process.env.ECFR_SECTIONS),
    eurLexMdrArticles: csv(process.env.EUR_LEX_MDR_ARTICLES),
    // Annex sections as "ANNEX:SECTION", e.g. "IX:2.4,IX:4.10". Empty = defaults in eurLexRepository.
    eurLexMdrAnnexSections: csv(process.env.EUR_LEX_MDR_ANNEX_SECTIONS),
  },
};

export function assertRuntimeConfig(): void {
  if (!config.db.connectionString) {
    required("PGDATABASE", config.db.database);
  }
  const az = config.azureOpenai;
  if (az.endpoint) {
    if (!az.apiKey)
      console.warn(
        "[config] AZURE_OPENAI_API_KEY is not set — Azure OpenAI calls will fail.",
      );
    if (!az.embeddingDeployment) {
      console.warn(
        "[config] AZURE_OPENAI_EMBEDDING_DEPLOYMENT is not set. Guidance/document embeddings and semantic search " +
          "will fail. Deploy text-embedding-3-small in Azure and put its deployment name here.",
      );
    }
  } else if (process.env.ZURE_OPENAI_ENDPOINT) {
    console.warn(
      "[config] Found ZURE_OPENAI_ENDPOINT — did you mean AZURE_OPENAI_ENDPOINT? (missing 'A')",
    );
  } else if (!config.openai.apiKey) {
    console.warn(
      "[config] Neither AZURE_OPENAI_ENDPOINT nor OPENAI_API_KEY is set. LLM-backed endpoints (impact analysis, embeddings) will fail until one is configured in .env.",
    );
  }
}