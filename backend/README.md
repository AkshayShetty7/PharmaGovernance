# Governance Backend

Node.js + TypeScript API for the medical device regulatory change-impact governance app.
Stack: Express, PostgreSQL + pgvector, OpenAI GPT-4.1 (reasoning) and text-embedding-3-small (guidance search).

## Folder structure

```
src/
  routes/        Express route definitions
  controllers/    HTTP request/response handling only
  services/       Business logic (change analysis orchestration, dashboard stats, standards flagging)
  pipeline/       Step-by-step "analyze a change" orchestration
  repository/     Data access: Postgres (products, changes, reports, guidance_chunks) and
                   live regulatory APIs (openFDA, eCFR; EUDAMED is stubbed, see below)
  llm/            OpenAI client wrapper + prompt templates
  ml/             Guidance-document chunking + embedding
  middleware/     Error handling, request validation, request logging
  data/           SQL migrations
  utils/          Logger, custom error classes
  types.ts        Shared types (kept in sync with frontend/src/data/types.ts)
  config.ts       Env var loading/validation
  db.ts           Postgres pool
  app.ts          Express app + middleware wiring
  server.ts       Entry point
scripts/
  migrate.ts        Runs SQL files in src/data/migrations
  seed.ts           Loads sample products/changes/report matching the frontend's old mock data
  ingestGuidance.ts Chunks + embeds PDFs from docs/guidance/ into guidance_chunks
docs/
  guidance/         Put guidance PDFs here (see docs/guidance/README.md for what to download)
```

## Setup

1. Install PostgreSQL 15+ with the [pgvector](https://github.com/pgvector/pgvector) extension available.
2. Create a database, e.g. `createdb governance`.
3. Copy `.env.example` to `.env` and fill in your DB credentials and `OPENAI_API_KEY`.
4. Install dependencies:
   ```
   npm install
   ```
5. Run migrations:
   ```
   npm run migrate
   ```
6. (Optional but recommended for a first run) seed sample data:
   ```
   npm run seed
   ```
7. Start the dev server:
   ```
   npm run dev
   ```
   The API listens on `http://localhost:4000` by default (`PORT` in `.env`). Health check: `GET /health`.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/dashboard` | Stats + chart data for the dashboard |
| GET | `/api/change-requests` | List of change request summaries |
| GET | `/api/change-requests/:id` | Full detail for one change request (e.g. `CHG-1023`) |
| POST | `/api/change-requests` | Submit a new change; runs the full analysis pipeline (openFDA lookup + guidance retrieval + GPT-4.1) and returns the report |
| GET | `/api/products` | List products |
| GET | `/api/products/:id` | Get one product |
| POST | `/api/products` | Create a product |
| GET | `/api/products/:id/regulatory-snapshots` | Raw openFDA/eCFR/EUDAMED pulls saved for that product (audit trail of live data used) |
| GET | `/api/change-requests/:id/audit-log` | Step-by-step trail for one change: what was fetched from openFDA, which guidance chunks were retrieved, and the resulting LLM call |
| GET | `/api/reports` | List all saved reports |

`POST /api/change-requests` body:
```json
{
  "productId": "<uuid>",
  "changeType": "Material Change",
  "changeDescription": "Changing the casing material on the device from ABS to polycarbonate.",
  "owner": "Priya S."
}
```

## Connecting the frontend

The frontend (Vite, default port 5173) should call this API instead of `frontend/src/data/mockData.ts`.

1. In `backend/.env`, `CORS_ORIGIN` already defaults to `http://localhost:5173` — update it if your frontend runs elsewhere.
2. In the frontend, add a `.env` with:
   ```
   VITE_API_URL=http://localhost:4000/api
   ```
3. Replace the mock data imports in `frontend/src/pages/*.tsx` with `fetch(`${import.meta.env.VITE_API_URL}/...`)` calls (or a small `src/lib/api.ts` wrapper) — response shapes match `frontend/src/data/types.ts` exactly, so no component changes should be needed beyond swapping the data source.

## Ingesting guidance documents (pgvector embeddings)

1. See `docs/guidance/README.md` for the exact documents to download (FDA 510(k)-change
   guidance, MDCG 2020-3, and optional follow-ups) and where to save them.
2. Drop the PDFs into `docs/guidance/fda/` and `docs/guidance/eu/`.
3. That's it — **ingestion happens automatically every time the server starts**
   (`src/ml/guidanceSync.ts`, called from `src/server.ts`). It hashes every PDF in
   `docs/guidance/**` and compares it against the `guidance_documents` tracking table:
   - New file, or a file whose content changed since last sync → chunked, embedded, stored.
   - Unchanged file → skipped entirely, no OpenAI calls.
   - File that was deleted from the folder → its chunks are removed from `guidance_chunks` too.

   So the normal workflow is: add/remove/replace PDFs in `docs/guidance/`, then
   `npm run dev` (or restart the running server). Set `GUIDANCE_AUTO_SYNC=false` in
   `.env` to disable this and sync manually instead.
4. To sync on demand without restarting the server: `npm run ingest-guidance`
5. To force re-ingest one file regardless of its hash: `npm run ingest-guidance -- --file docs/guidance/fda/some-doc.pdf`
6. Verify: `SELECT source_doc, chunk_count, ingested_at FROM guidance_documents;`

The pipeline (`src/pipeline/changeAnalysisPipeline.ts`) automatically pulls the top-5
most relevant chunks for every change description via `retrieveRelevantGuidance()`
and feeds them to GPT-4.1 as context.

## Knowledge Base and Assistant (user documents, folder-scoped Q&A)

Users create folders (e.g. one per device with its SOPs) in the **Knowledge Base** page,
add documents, and click **Index**. The **Assistant** page answers questions from one
selected folder only, streamed word by word, with citations to the file and page.

- Migration: `src/data/migrations/019_knowledge_base.sql` (`kb_folders`, `kb_documents`
  with the original file in `content BYTEA`, `kb_chunks` with `page_number` + `VECTOR(1536)`).
  `020_kb_chats_not_stored.sql` drops the chat tables an earlier version created. Run `npm run migrate`.
- Indexing (`src/services/kbIndexService.ts`): per document, extract text (per page for PDFs) →
  chunk (1,200 chars, 200 overlap) → embed in batches of 50 → store in one transaction.
  Progress is streamed as Server-Sent Events from `GET /api/kb/folders/:id/index/events`.
  Job state is in memory; documents interrupted by a restart go back to `pending`.
- Retrieval (`searchFolder` in `src/repository/knowledgeBaseRepository.ts`): exact cosine search
  over the folder's chunks fused with Postgres full-text rank (helps with document numbers and
  standard names). Top 8 chunks go to the model as numbered sources.
- Chat (`src/services/kbChatService.ts`): **chats are not stored**. `POST /api/kb/chat` takes
  `{ folderId, content, history }` (the browser sends the current chat's recent turns), rewrites
  follow-ups into a standalone query, and returns SSE events `status → sources → delta… → done | error`.
  The answer must use only the sources and cite them as `[n]`. Closing the request stops generation.
- Limits: 20 files per upload call, 25 MB per file; `RATE_LIMIT_KB_UPLOAD_PER_15MIN` (120) and
  `RATE_LIMIT_KB_CHAT_PER_MIN` (20).

## Connecting to Supabase

Supabase is just managed PostgreSQL with pgvector available, so no code changes are
needed — only `.env`.

1. Create a project at [supabase.com](https://supabase.com) (or use an existing one).
2. Enable pgvector: Dashboard → **Database** → **Extensions** → search "vector" → enable.
   (`npm run migrate` also runs `CREATE EXTENSION IF NOT EXISTS vector;`, which works on
   Supabase too — enabling it in the dashboard first just avoids relying on that.)
3. Get your connection details: Dashboard → **Project Settings** → **Database** →
   **Connection info** / **Connection string**.
4. Edit `backend/.env` (the file you already created from `.env.example`) and replace
   the local Postgres values with your Supabase ones — see the commented-out
   "Supabase example" block in `.env.example` for the exact field names:
   ```
   PGHOST=db.<project-ref>.supabase.co
   PGPORT=5432
   PGDATABASE=<shown on the dashboard>
   PGUSER=<shown on the dashboard>
   PGPASSWORD=<your database password>
   PGSSL=true
   ```
   If your network doesn't support IPv6 (Supabase's direct `db.*` host is IPv6-only),
   use the **Session Pooler** host shown on the same dashboard page instead
   (`aws-0-<region>.pooler.supabase.com`, port `5432`, `PGSSL=true`) — it's IPv4-compatible
   and works fine with this app's connection pool since it's a long-running server, not serverless.
5. Re-run migrations against Supabase (this creates all tables there, including the
   `guidance_documents` tracking table added for the sync feature):
   ```
   npm run migrate
   ```
6. Optional: `npm run seed` to load sample data, matching the frontend's old mock data.
7. `npm run dev` — on start it connects to Supabase and runs the guidance sync described
   above against the Supabase database.

Nothing else changes: same tables, same `guidance_chunks`/pgvector search, same API.

## Notes on data sources

- **openFDA** (`repository/openFdaRepository.ts`) is free and requires no API key; used for 510(k)/classification/recall lookups.
- **eCFR** (`repository/ecfrRepository.ts`) is free; used for pulling literal 21 CFR text.
- **EUDAMED** (`repository/eudamedRepository.ts`) currently has no stable public REST API — this repository is a placeholder that throws a clear error until it's replaced with a licensed feed or an official API.
- **Guidance documents** (FDA change guidance, MDCG 2020-3, etc.) are not available via any API — ingest them manually with `ml/embeddings.ts#ingestGuidanceDocument` (write a small one-off script that reads your PDFs, extracts text, and calls it).
- **Harmonized standards** (ISO 13485, IEC 60601, IEC 62304, ...) are licensed and are never fabricated by the LLM. `services/standardsFlagService.ts` does keyword-based detection and flags them for human regulatory-affairs review instead.
- This app does not replace a qualified regulatory affairs reviewer — every LLM-generated analysis should get a human sign-off before being treated as final.
