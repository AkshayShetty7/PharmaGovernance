import OpenAI, { AzureOpenAI } from "openai";
import { config } from "../config.js";
import { UpstreamServiceError } from "../utils/errors.js";

const EMBEDDING_DIMENSIONS = 1536;
const EMBED_BATCH_SIZE = 100;

const useAzure = () => Boolean(config.azureOpenai.endpoint);
const provider = () => (useAzure() ? "Azure OpenAI" : "OpenAI");

let client: OpenAI | null = null;

function normalizeAzureEndpoint(raw: string): string {
  const trimmed = raw.trim().replace(/^["']|["']$/g, "");
  try {
    return new URL(trimmed).origin + "/";
  } catch {
    throw new UpstreamServiceError(
      "Azure OpenAI",
      `AZURE_OPENAI_ENDPOINT is not a valid URL — expected e.g. https://<resource>.openai.azure.com/`,
    );
  }
}

function explainAzure404(
  err: unknown,
  deployment: string,
  operation: "chat/completions" | "embeddings",
): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (!useAzure() || !/404/.test(msg)) return msg;
  const az = config.azureOpenai;
  const url = `${normalizeAzureEndpoint(az.endpoint)}openai/deployments/${deployment}/${operation}?api-version=${az.apiVersion}`;
  return (
    `${msg}. Called: ${url} — check that (1) a deployment named "${deployment}" exists in THIS resource ` +
    `(Azure AI Foundry → Deployments; the name, not the model, must match), (2) the endpoint is the ` +
    `resource's Azure OpenAI endpoint, and (3) the api-version is supported.`
  );
}

function getClient(): OpenAI {
  if (client) return client;
  const az = config.azureOpenai;
  if (useAzure()) {
    if (!az.apiKey)
      throw new UpstreamServiceError(
        "Azure OpenAI",
        "AZURE_OPENAI_API_KEY is not configured",
      );
    client = new AzureOpenAI({
      endpoint: normalizeAzureEndpoint(az.endpoint),
      apiKey: az.apiKey,
      apiVersion: az.apiVersion,
    });
  } else {
    if (!config.openai.apiKey) {
      throw new UpstreamServiceError(
        "OpenAI",
        "No LLM configured: set AZURE_OPENAI_ENDPOINT + AZURE_OPENAI_API_KEY, or OPENAI_API_KEY",
      );
    }
    client = new OpenAI({ apiKey: config.openai.apiKey });
  }
  return client;
}

function chatModel(): string {
  return useAzure()
    ? config.azureOpenai.chatDeployment
    : config.openai.chatModel;
}

function embeddingModel(): string {
  if (!useAzure()) return config.openai.embeddingModel;
  const deployment = config.azureOpenai.embeddingDeployment;
  if (!deployment) {
    throw new UpstreamServiceError(
      "Azure OpenAI embeddings",
      "AZURE_OPENAI_EMBEDDING_DEPLOYMENT is not configured (deploy text-embedding-3-small and set its deployment name)",
    );
  }
  return deployment;
}

function checkDimensions(vectors: number[][]): number[][] {
  const bad = vectors.find((v) => v.length !== EMBEDDING_DIMENSIONS);
  if (bad) {
    throw new UpstreamServiceError(
      `${provider()} embeddings`,
      `Embedding model returned ${bad.length} dimensions; the database expects ${EMBEDDING_DIMENSIONS}. ` +
        `Use text-embedding-3-small or text-embedding-ada-002.`,
    );
  }
  return vectors;
}

export async function chatComplete(
  systemPrompt: string,
  userPrompt: string,
  opts?: { jsonMode?: boolean; temperature?: number },
): Promise<string> {
  const openai = getClient();
  try {
    const completion = await openai.chat.completions.create({
      model: chatModel(), // Azure: deployment name (e.g. "gpt-4.1")
      temperature: opts?.temperature ?? 0.2,
      response_format: opts?.jsonMode ? { type: "json_object" } : undefined,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });
    const content = completion.choices[0]?.message?.content;
    if (!content)
      throw new UpstreamServiceError(provider(), "Empty completion response");
    return content;
  } catch (err) {
    if (err instanceof UpstreamServiceError) throw err;
    throw new UpstreamServiceError(
      provider(),
      explainAzure404(err, chatModel(), "chat/completions"),
    );
  }
}

export async function chatCompleteStream(
  systemPrompt: string,
  userPrompt: string,
  opts: {
    jsonMode?: boolean;
    temperature?: number;
    onDelta: (text: string) => void;
  },
): Promise<string> {
  const openai = getClient();
  let content = "";
  try {
    const stream = await openai.chat.completions.create({
      model: chatModel(),
      temperature: opts.temperature ?? 0.2,
      response_format: opts.jsonMode ? { type: "json_object" } : undefined,
      stream: true,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });
    for await (const chunk of stream) {
      // Azure sends some chunks with no choices (content-filter metadata) — skip them.
      const piece = chunk.choices?.[0]?.delta?.content;
      if (piece) {
        content += piece;
        opts.onDelta(piece);
      }
    }
  } catch (err) {
    if (err instanceof UpstreamServiceError) throw err;
    throw new UpstreamServiceError(
      provider(),
      explainAzure404(err, chatModel(), "chat/completions"),
    );
  }
  if (!content)
    throw new UpstreamServiceError(provider(), "Empty completion response");
  return content;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Multi-turn streaming completion (used by the Knowledge Base assistant).
 * `signal` aborts the upstream request when the client disconnects or presses Stop.
 */
export async function chatStreamMessages(
  messages: ChatMessage[],
  opts: { temperature?: number; signal?: AbortSignal; onDelta: (text: string) => void },
): Promise<string> {
  const openai = getClient();
  let content = "";
  try {
    const stream = await openai.chat.completions.create(
      { model: chatModel(), temperature: opts.temperature ?? 0.1, stream: true, messages },
      { signal: opts.signal },
    );
    for await (const chunk of stream) {
      const piece = chunk.choices?.[0]?.delta?.content;
      if (piece) {
        content += piece;
        opts.onDelta(piece);
      }
    }
  } catch (err) {
    if (opts.signal?.aborted) return content; // stopped by the user — keep what we have
    if (err instanceof UpstreamServiceError) throw err;
    throw new UpstreamServiceError(provider(), explainAzure404(err, chatModel(), "chat/completions"));
  }
  return content;
}

export async function embedText(text: string): Promise<number[]> {
  const [vector] = await embedBatch([text]);
  return vector;
}

export async function embedBatch(texts: string[]): Promise<number[][]> {
  const openai = getClient();
  const model = embeddingModel();
  const out: number[][] = [];
  try {
    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      const res = await openai.embeddings.create({
        model,
        input: texts.slice(i, i + EMBED_BATCH_SIZE),
      });
      // Results carry an index; sort defensively so vectors line up with inputs.
      const ordered = [...res.data]
        .sort((a, b) => a.index - b.index)
        .map((d) => d.embedding);
      out.push(...checkDimensions(ordered));
    }
    return out;
  } catch (err) {
    if (err instanceof UpstreamServiceError) throw err;
    throw new UpstreamServiceError(
      `${provider()} embeddings`,
      explainAzure404(err, model, "embeddings"),
    );
  }
}
