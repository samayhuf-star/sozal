"use client";

import { Check, Copy, ListTodo, MessageCircle, Paperclip, SendHorizontal, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ASSISTANT_PROVIDERS, FILE_TYPES, MAX_FILES, MAX_FILE_BYTES, PROVIDER_LABELS, type AssistantProvider, type ChatFile, type PendingAction } from "@/lib/assistant/types";

type Message = { role: "user" | "assistant"; text: string; files?: string[]; quote?: string; by?: string; pending?: PendingAction[]; error?: boolean };

const STORE = "sozal-assistant";
const EXTENSIONS: Record<string, string> = { md: "text/markdown", csv: "text/csv", txt: "text/plain", json: "application/json" };

function readFile(file: File): Promise<ChatFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name || "screenshot.png", mimeType: FILE_TYPES.includes(file.type) ? file.type : EXTENSIONS[file.name.split(".").pop()?.toLowerCase() ?? ""], data: String(reader.result).split(",")[1] ?? "" });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : "Copy message"}
      className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
      onClick={() => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined)}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  );
}

export function AssistantChat() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [provider, setProvider] = useState<AssistantProvider>("gemini");
  const [available, setAvailable] = useState<AssistantProvider[] | null>(null);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  function show() {
    setOpen(true);
    if (available) return;
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as { messages?: Message[]; provider?: AssistantProvider } | null;
      if (Array.isArray(saved?.messages)) setMessages(saved.messages);
      if (saved?.provider && ASSISTANT_PROVIDERS.includes(saved.provider)) setProvider(saved.provider);
    } catch {
      // Private browsing or damaged data: start with an empty chat.
    }
    fetch("/api/assistant").then((response) => response.json()).then((json: { providers?: AssistantProvider[] }) => setAvailable(json.providers ?? []), () => setAvailable([]));
  }

  useEffect(() => {
    if (!open) return;
    end.current?.scrollIntoView({ block: "end" });
    try {
      localStorage.setItem(STORE, JSON.stringify({ provider, messages: messages.slice(-60) }));
    } catch {
      // The chat still works without being remembered.
    }
  }, [messages, provider, open, busy]);

  async function attach(list: File[]) {
    setNotice("");
    const good = list.filter((file) => FILE_TYPES.includes(file.type) || EXTENSIONS[file.name.split(".").pop()?.toLowerCase() ?? ""]);
    const small = good.filter((file) => file.size <= MAX_FILE_BYTES);
    if (good.length < list.length) setNotice("Attach pictures, PDFs or text files.");
    else if (small.length < good.length) setNotice("Each file can be up to 8 MB.");
    else if (files.length + small.length > MAX_FILES) setNotice(`Up to ${MAX_FILES} files per message.`);
    const read = await Promise.all(small.map(readFile));
    setFiles((current) => [...current, ...read].slice(0, MAX_FILES));
  }

  async function call(body: unknown, quote: string) {
    setBusy(true);
    let reply: Message;
    try {
      const response = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await response.json().catch(() => null)) as { text?: string; pending?: PendingAction[]; provider?: AssistantProvider; error?: { message?: string } } | null;
      reply = response.ok && json?.text
        ? { role: "assistant", text: json.text, quote, pending: json.pending, by: json.provider ? PROVIDER_LABELS[json.provider] : undefined }
        : { role: "assistant", text: json?.error?.message ?? "Sozal could not answer. Check the task list before trying again.", quote, error: true };
    } catch {
      reply = { role: "assistant", text: "The connection dropped. Check the task list before sending it again: the work may have been done.", quote, error: true };
    }
    setMessages((current) => [...current, reply]);
    setBusy(false);
    router.refresh();
  }

  function send() {
    const text = draft.trim();
    if (busy || (!text && !files.length)) return;
    const next: Message = { role: "user", text: text || "Look at the attached file.", files: files.map((file) => file.name) };
    // Errors are shown to the user but kept out of what the model reads.
    const history = [...messages.filter((message) => !message.error), next].slice(-20).map(({ role, text: body }) => ({ role, text: body.slice(0, 20_000) }));
    while (history[0].role !== "user") history.shift();
    setMessages((current) => [...current, next]);
    setDraft("");
    setFiles([]);
    setNotice("");
    void call({ provider, messages: history, files }, next.text);
  }

  function decide(index: number, action: PendingAction, yes: boolean) {
    setMessages((current) => current.map((message, i) => (i === index ? { ...message, pending: message.pending?.filter((item) => item !== action) } : message)));
    if (yes) void call({ confirm: action.token }, action.label);
  }

  if (!open) {
    return (
      <button type="button" onClick={show} aria-label="Open assistant" className="fixed right-4 bottom-20 z-40 grid md:right-5 md:bottom-5 size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105">
        <MessageCircle className="size-6" />
      </button>
    );
  }

  return (
    <section
      aria-label="Assistant"
      className="fixed inset-0 z-50 flex flex-col border border-border bg-card shadow-2xl sm:inset-auto sm:right-5 sm:bottom-5 sm:h-[min(680px,calc(100dvh-40px))] sm:w-[420px] sm:rounded-2xl"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); void attach([...event.dataTransfer.files]); }}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
    >
      <header className="flex items-center gap-1 border-b border-border px-3 py-2.5">
        <label className="mr-auto flex items-center gap-2 text-sm font-semibold">
          Assistant
          <select value={provider} onChange={(event) => setProvider(event.target.value as AssistantProvider)} aria-label="AI model" className="rounded-lg border border-input bg-card px-2 py-1 text-sm font-normal">
            {ASSISTANT_PROVIDERS.map((name) => <option key={name} value={name}>{PROVIDER_LABELS[name]}{available && !available.includes(name) ? " (no key)" : ""}</option>)}
          </select>
        </label>
        <Link href="/dashboard/tasks" aria-label="Tasks" title="Tasks" className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"><ListTodo className="size-4" /></Link>
        <button type="button" aria-label="Clear chat" title="Clear chat" disabled={busy} onClick={() => setMessages([])} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"><Trash2 className="size-4" /></button>
        <button type="button" aria-label="Close assistant" onClick={() => setOpen(false)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"><X className="size-4" /></button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
        {messages.length === 0 ? <p className="text-sm text-muted-foreground">Tell me what to do, for example &ldquo;Make 30 Shorts for Klenzer Apps&rdquo; or &ldquo;What is going out this week?&rdquo; You can paste a screenshot.</p> : null}
        {messages.map((message, index) => (
          <div key={index} className={message.role === "user" ? "ml-10" : "mr-4"}>
            {message.quote ? <blockquote className="mb-1 line-clamp-3 border-l-2 border-primary pl-2 text-xs whitespace-pre-wrap text-muted-foreground">{message.quote}</blockquote> : null}
            <div className={`rounded-2xl px-3.5 py-2.5 text-sm leading-6 break-words whitespace-pre-wrap select-text ${message.role === "user" ? "bg-primary text-primary-foreground" : message.error ? "border border-danger-border bg-danger-soft text-danger-ink" : "bg-secondary"}`}>
              {message.text}
              {message.files?.length ? <span className="mt-1 block text-xs opacity-80">{message.files.join(", ")}</span> : null}
            </div>
            {message.pending?.map((action) => (
              <div key={action.token} className="mt-2 rounded-xl border border-border p-3 text-sm">
                <p className="font-medium">{action.label}?</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={busy} onClick={() => decide(index, action, true)} className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-50">Confirm</button>
                  <button type="button" disabled={busy} onClick={() => decide(index, action, false)} className="rounded-lg border border-border px-3 py-1.5">No</button>
                </div>
              </div>
            ))}
            <div className={`mt-0.5 flex items-center gap-1 text-xs text-muted-foreground ${message.role === "user" ? "justify-end" : ""}`}>
              <CopyButton text={message.text} />
              {message.by}
            </div>
          </div>
        ))}
        {busy ? <p className="animate-pulse text-sm text-muted-foreground">Working on it…</p> : null}
        <div ref={end} />
      </div>

      <form className="border-t border-border p-3" onSubmit={(event) => { event.preventDefault(); send(); }}>
        {notice ? <p role="alert" className="mb-2 text-xs text-destructive">{notice}</p> : null}
        {files.length ? (
          <ul className="mb-2 flex flex-wrap gap-2">
            {files.map((file, index) => (
              <li key={index} className="flex max-w-full items-center gap-1.5 rounded-lg border border-border p-1 pr-2 text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the pasted file */}
                {file.mimeType.startsWith("image/") ? <img src={`data:${file.mimeType};base64,${file.data}`} alt="" className="size-9 rounded object-cover" /> : null}
                <span className="max-w-36 truncate">{file.name}</span>
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}><X className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex items-end gap-2">
          <input ref={picker} type="file" multiple hidden accept={[...FILE_TYPES, ".md", ".csv"].join(",")} onChange={(event) => { void attach([...(event.target.files ?? [])]); event.target.value = ""; }} />
          <button type="button" aria-label="Attach files" onClick={() => picker.current?.click()} className="rounded-lg p-2.5 text-muted-foreground hover:bg-secondary hover:text-foreground"><Paperclip className="size-4" /></button>
          <textarea
            autoFocus
            rows={Math.min(6, Math.max(1, draft.split("\n").length))}
            maxLength={20000}
            value={draft}
            aria-label="Message"
            placeholder="Message, or paste a screenshot"
            onChange={(event) => setDraft(event.target.value)}
            onPaste={(event) => { const pasted = [...event.clipboardData.files]; if (pasted.length) { event.preventDefault(); void attach(pasted); } }}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }}
            className="max-h-40 min-h-10 flex-1 resize-none rounded-xl border border-input bg-card px-3 py-2 text-base outline-none focus:border-primary sm:text-sm"
          />
          <button type="submit" aria-label="Send" disabled={busy || (!draft.trim() && !files.length)} className="rounded-xl bg-primary p-2.5 text-primary-foreground disabled:opacity-40"><SendHorizontal className="size-4" /></button>
        </div>
      </form>
    </section>
  );
}
