import { chatComplete, chatStreamMessages, embedText, type ChatMessage } from "../llm/openaiClient.js";
import { getFolder, searchFolder, type KbCitation } from "../repository/knowledgeBaseRepository.js";
import { ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

/**
 * Folder-scoped Q&A. Stateless: nothing is stored. The browser keeps the
 * conversation for the current session and sends recent turns with each question.
 */

const TOP_K = 8;
const HISTORY_TURNS = 8;
const EXCERPT_CHARS = 420;

export interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export type ChatStreamEvent =
  | { type: "status"; message: string }
  | { type: "sources"; citations: KbCitation[] }
  | { type: "delta"; text: string }
  | { type: "done"; content: string; citations: KbCitation[]; folderId: string }
  | { type: "error"; error: string };

const SYSTEM_PROMPT = (folderName: string) =>
  [
    `You are a regulatory and quality documentation assistant. You answer questions using ONLY the numbered SOURCES below, which come from the document folder "${folderName}".`,
    "Rules:",
    "- Base every statement on the sources. Do not use outside knowledge, and never invent procedures, numbers, dates, document IDs or requirements.",
    "- Cite the source of each statement with its number in square brackets, e.g. [1] or [2][4], placed right after the sentence it supports.",
    "- If the sources do not contain the answer, say clearly that the folder's documents don't cover it, and mention what related information they do contain (with citations), if any.",
    "- If sources conflict, point out the conflict and cite both.",
    "- Be concise and practical. Use short paragraphs, bullet lists and **bold** for key terms where helpful. Keep exact document numbers, section numbers and standard editions as written.",
  ].join("\n");

function sourcesBlock(citations: KbCitation[], texts: string[]): string {
  return citations
    .map((c, i) => `[${c.n}] ${c.fileName}${c.page ? `, page ${c.page}` : ""}\n${texts[i]}`)
    .join("\n\n---\n\n");
}

/** Turns a follow-up ("what about its shelf life?") into a standalone search query. */
async function standaloneQuery(history: HistoryTurn[], question: string): Promise<string> {
  if (!history.length) return question;
  const recent = history.slice(-4).map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 600)}`).join("\n");
  try {
    const q = await chatComplete(
      "Rewrite the user's latest question as one standalone search query for a document search engine. Resolve pronouns using the conversation. Return only the query text.",
      `CONVERSATION:\n${recent}\n\nLATEST QUESTION: ${question}`,
      { temperature: 0 },
    );
    return q.trim().slice(0, 500) || question;
  } catch (err) {
    logger.warn("KB chat: query rewrite failed, using raw question", { error: err instanceof Error ? err.message : String(err) });
    return `${history.filter((m) => m.role === "user").slice(-1)[0]?.content ?? ""} ${question}`.trim();
  }
}

export async function askFolder(
  input: { folderId: string; content: string; history: HistoryTurn[] },
  send: (e: ChatStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const question = input.content.trim();
  if (!question) throw new ValidationError("Type a question.");
  const folder = await getFolder(input.folderId);
  if (!folder.indexedCount) throw new ValidationError(`"${folder.name}" has no indexed documents yet. Index the folder first.`);
  const history = input.history.slice(-HISTORY_TURNS);

  // Retrieve
  send({ type: "status", message: `Searching “${folder.name}”…` });
  const searchText = await standaloneQuery(history, question);
  const hits = await searchFolder(folder.id, searchText, await embedText(searchText), TOP_K);
  const citations: KbCitation[] = hits.map((h, i) => ({
    n: i + 1,
    chunkId: h.chunkId,
    documentId: h.documentId,
    fileName: h.fileName,
    page: h.page,
    excerpt: h.text.length > EXCERPT_CHARS ? `${h.text.slice(0, EXCERPT_CHARS)}…` : h.text,
    score: h.score,
  }));
  send({ type: "sources", citations });

  // Generate (streamed)
  let answer: string;
  if (!hits.length) {
    answer = `I couldn't find anything about this in the documents in **${folder.name}**. Try rephrasing, or add the relevant document to the folder and index it.`;
    send({ type: "delta", text: answer });
  } else {
    send({ type: "status", message: "Writing answer…" });
    const messages: ChatMessage[] = [
      { role: "system", content: `${SYSTEM_PROMPT(folder.name)}\n\nSOURCES:\n\n${sourcesBlock(citations, hits.map((h) => h.text))}` },
      ...history.map((m) => ({ role: m.role, content: m.content }) as ChatMessage),
      { role: "user", content: question },
    ];
    answer = await chatStreamMessages(messages, { signal, onDelta: (text) => send({ type: "delta", text }) });
    if (signal.aborted) return;
    if (!answer.trim()) answer = "_(no answer was generated)_";
  }

  // Keep only the sources the answer actually cites (numbers stay as in the text).
  const cited = new Set([...answer.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
  send({ type: "done", content: answer, citations: citations.filter((c) => cited.has(c.n)), folderId: folder.id });
}
