import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowUp, CornerDownRight, Loader2, Plus, Sparkles, Square, Folder } from "lucide-react";
import MiniMarkdown from "../../components/MiniMarkdown";
import { kb, type ChatTurn, type KbCitation, type KbFolder } from "../../api/knowledge";
import "./knowledge.css";
import Select from "../../components/Select";

const SUGGESTIONS = [
  "Summarise the purpose and scope of each SOP in this folder.",
  "What are the steps for handling a customer complaint?",
  "Which standards (with editions) are referenced, and in which documents?",
  "What records must be kept, and for how long?",
];

/** A message on screen. Chats are not saved: they live only until the page is left or "New chat" is clicked. */
interface UiMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  citations: KbCitation[];
  folderId: string;
  streaming?: boolean;
  status?: string | null;
}

let nextId = 1;

export default function Assistant() {
  const [params] = useSearchParams();
  const [folders, setFolders] = useState<KbFolder[] | null>(null);
  const [folderId, setFolderId] = useState<string>(params.get("folder") ?? "");
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    kb.listFolders()
      .then((fs) => {
        setFolders(fs);
        setFolderId((cur) => cur || fs.find((f) => f.indexedCount > 0)?.id || "");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load folders."));
    return () => abortRef.current?.abort();
  }, []);

  // Keep the newest text in view while streaming, unless the user scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const folder = folders?.find((f) => f.id === folderId) ?? null;
  const usable = (folders ?? []).filter((f) => f.indexedCount > 0);

  const newChat = () => {
    abortRef.current?.abort();
    setMessages([]);
    setError(null);
    setInput("");
    setTimeout(() => textRef.current?.focus(), 0);
  };

  const send = async (text?: string) => {
    const content = (text ?? input).trim();
    if (!content || busy) return;
    if (!folder || !folder.indexedCount) {
      setError("Select a folder with indexed documents first.");
      return;
    }
    setError(null);
    setBusy(true);
    setInput("");
    if (textRef.current) textRef.current.style.height = "auto";
    stickRef.current = true;

    // Previous finished turns go along so follow-up questions keep their context.
    // Only the last 8 messages (4 questions + answers) are used by the server, so only those are sent.
    const history: ChatTurn[] = messages
      .filter((m) => !m.streaming && m.content)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 12000) }));
    const user: UiMessage = { id: nextId++, role: "user", content, citations: [], folderId: folder.id };
    const bot: UiMessage = { id: nextId++, role: "assistant", content: "", citations: [], folderId: folder.id, streaming: true, status: "Starting…" };
    setMessages((m) => [...m, user, bot]);
    const patchBot = (fn: (m: UiMessage) => UiMessage) => setMessages((all) => all.map((m) => (m.id === bot.id ? fn(m) : m)));

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await kb.ask(
        folder.id,
        content,
        history,
        (e) => {
          if (e.type === "status") patchBot((m) => ({ ...m, status: e.message }));
          else if (e.type === "sources") patchBot((m) => ({ ...m, citations: e.citations }));
          else if (e.type === "delta") patchBot((m) => ({ ...m, status: null, content: m.content + e.text }));
          else if (e.type === "done") patchBot((m) => ({ ...m, content: e.content, citations: e.citations, streaming: false, status: null }));
          else if (e.type === "error") setError(e.error);
        },
        ctrl.signal,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      // Stopped or failed: keep any partial text (marked as stopped), drop an empty bubble.
      setMessages((all) =>
        all.flatMap((m) => {
          if (m.id !== bot.id || !m.streaming) return [m];
          if (!m.content) return ctrl.signal.aborted ? [{ ...m, streaming: false, status: null, content: "_(stopped)_", citations: [] }] : [];
          const cited = new Set([...m.content.matchAll(/\[(\d{1,2})\]/g)].map((x) => Number(x[1])));
          return [{ ...m, streaming: false, status: null, content: ctrl.signal.aborted ? `${m.content.trimEnd()}\n\n_(stopped)_` : m.content, citations: m.citations.filter((c) => cited.has(c.n)) }];
        }),
      );
      if (abortRef.current === ctrl) abortRef.current = null;
      setBusy(false);
      setTimeout(() => textRef.current?.focus(), 0);
    }
  };

  const stop = () => abortRef.current?.abort();
  const lastAnswerId = [...messages].reverse().find((m) => m.role === "assistant" && !m.streaming && m.content)?.id;
  const questionFor = (answerId: number) => {
    const i = messages.findIndex((m) => m.id === answerId);
    return i > 0 && messages[i - 1].role === "user" ? messages[i - 1].content : "";
  };

  return (
    <div className="chat-shell chat-shell-single">
      <section className="chat-main">
        <div className="chat-top">
          <div className="chat-top-title">AI Assistant</div>
          <Select
            className="chat-folder-select"
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
            disabled={busy || !folders}
            aria-label="Folder to search" icon={Folder}
          >
            {!folders && <option>Loading folders…</option>}
            {folders && !usable.length && <option value="">No indexed folders</option>}
            {folders && !!usable.length && !folder && <option value="">Select a folder…</option>}
            {(folders ?? []).map((f) => (
              <option key={f.id} value={f.id} disabled={!f.indexedCount}>
                {f.name} — {f.indexedCount ? `${f.indexedCount} doc${f.indexedCount === 1 ? "" : "s"}` : "not indexed"}
              </option>
            ))}
          </Select>
          <button className="btn btn-secondary" onClick={newChat} disabled={!messages.length} title="Clear this chat and start a new one">
            <Plus /> New chat
          </button>
        </div>

        <div
          className="chat-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          {!messages.length ? (
            <div className="chat-welcome">
              <span className="icon"><Sparkles size={24} /></span>
              <h2>Ask your documents</h2>
              {folders && !usable.length ? (
                <p>
                  No folder has indexed documents yet. Go to the <Link to="/knowledge">Knowledge Base</Link>, create a folder, add documents and click
                  Index.
                </p>
              ) : (
                <>
                  <p>
                    Answers come only from {folder ? <strong>{folder.name}</strong> : "the selected folder"}, with citations to the exact file and page.
                  </p>
                  <div className="chat-suggestions">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} className="chat-suggestion" onClick={() => send(s)} disabled={!folder || busy}>
                        {s}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="chat-thread">
              {messages.map((m) =>
                m.role === "user" ? (
                  <div className="chat-row user" key={m.id}>
                    <div className="chat-bubble-user">{m.content}</div>
                  </div>
                ) : (
                  <AssistantMessage
                    key={m.id}
                    m={m}
                    // Follow-up suggestions only under the latest finished answer.
                    followUps={!busy && m.id === lastAnswerId ? followUpsFor(m, questionFor(m.id)) : []}
                    onFollowUp={(q) => send(q)}
                  />
                ),
              )}
            </div>
          )}
        </div>

        <div className="chat-composer-wrap">
          {error && (
            <div className="alert-box chat-error">
              <AlertTriangle /> <span>{error}</span>
            </div>
          )}
          <div className="chat-composer">
            <textarea
              ref={textRef}
              rows={1}
              value={input}
              placeholder={folder ? `Ask about ${folder.name}…` : "Select a folder, then ask a question…"}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              disabled={!folder}
            />
            {busy ? (
              <button className="chat-send stop" onClick={stop} title="Stop generating" aria-label="Stop generating">
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button className="chat-send" onClick={() => send()} disabled={!input.trim() || !folder} title="Send (Enter)" aria-label="Send">
                <ArrowUp size={18} />
              </button>
            )}
          </div>
          <div className="chat-disclaimer">Chats are not saved. AI answers can be wrong — check the cited source before relying on an answer.</div>
        </div>
      </section>
    </div>
  );
}

/**
 * Follow-up prompts under an answer. Built from the answer's own sources (no extra AI call),
 * so they always point at documents the folder really contains.
 */
function followUpsFor(m: UiMessage, question: string): string[] {
  // Stopped or nothing found: offer to retry with a broader question instead.
  if (m.content.includes("_(stopped)_")) return question ? [question] : [];
  if (/couldn't find anything/i.test(m.content)) return ["Which topics do the documents in this folder cover?"];
  const files = [...new Set(m.citations.map((c) => c.fileName))];
  const out: string[] = [];
  if (files[0]) out.push(`Quote the exact wording from ${files[0]}`);
  out.push("Summarise this answer in 3 bullet points");
  if (files.length > 1) out.push(`Where do ${files[0]} and ${files[1]} differ on this?`);
  else out.push("Which other documents in this folder cover this topic?");
  out.push("What records or evidence does this require?");
  return out.slice(0, 4);
}

function AssistantMessage({ m, followUps, onFollowUp }: { m: UiMessage; followUps: string[]; onFollowUp: (q: string) => void }) {
  const byNumber = useMemo(() => new Map(m.citations.map((c) => [c.n, c])), [m.citations]);
  const valid = useMemo(() => new Set(byNumber.keys()), [byNumber]);

  // Clicking a citation number opens the cited document at the cited page.
  const onCite = (n: number) => {
    const c = byNumber.get(n);
    if (c) window.open(kb.fileUrl(c.documentId, c.page), "_blank", "noopener,noreferrer");
  };
  // Hover card: file, page, match and the cited excerpt.
  const citeInfo = (n: number) => {
    const c = byNumber.get(n);
    if (!c) return null;
    return {
      title: c.fileName,
      meta: [c.page ? `Page ${c.page}` : null, `match ${Math.round(c.score * 100)}%`].filter(Boolean).join(" · "),
      excerpt: c.excerpt,
      action: c.page ? `Open at page ${c.page}` : "Open document",
    };
  };

  return (
    <div className="chat-row">
      <span className="chat-avatar"><Sparkles size={16} /></span>
      <div className="chat-answer">
        {m.status && !m.content ? (
          <span className="chat-status"><Loader2 size={15} className="kb-spin" /> {m.status}</span>
        ) : (
          <MiniMarkdown text={m.content} onCite={onCite} citeInfo={citeInfo} validCites={valid} streaming={m.streaming} />
        )}
        {followUps.length > 0 && (
          <div className="followups" aria-label="Suggested follow-up questions">
            {followUps.map((q, i) => (
              <button key={q} type="button" className="followup-chip" style={{ animationDelay: `${i * 60}ms` }} onClick={() => onFollowUp(q)}>
                <CornerDownRight size={13} /> {q}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}