export const ASSISTANT_PROVIDERS = ["gemini", "claude", "grok", "chatgpt"] as const;
export type AssistantProvider = (typeof ASSISTANT_PROVIDERS)[number];
export const PROVIDER_LABELS: Record<AssistantProvider, string> = { gemini: "Gemini", claude: "Claude", grok: "Grok", chatgpt: "ChatGPT" };

export type ChatTurn = { role: "user" | "assistant"; text: string };
export type ChatFile = { name: string; mimeType: string; data: string };

export const MAX_FILES = 4;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
/** What every model can be shown: pictures, PDFs and plain text. */
export const FILE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain", "text/csv", "text/markdown", "application/json"];

/** A change that waits for a click. The token is signed and names exactly what will happen. */
export type PendingAction = { token: string; label: string };
export type AssistantReply = { text: string; pending: PendingAction[]; provider: AssistantProvider; /** The backup that answered in place of Gemini. */ via?: string | null };

export const TASK_STATUSES = ["PENDING", "IN_PROGRESS", "DONE", "FAILED", "CANCELED"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
