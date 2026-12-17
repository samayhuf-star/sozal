/** Pure helpers (no server-only import) so they can be unit tested. */

const SECRET_KEYS = "api[_-]?key|access_token|refresh_token|client_secret|secret|authorization|password|token";

export function redactUpstream(text: string) {
  return text
    .replace(/bearer\s+[^\s"'\\]+/gi, "bearer [redacted]")
    .replace(new RegExp(`(["']?(?:${SECRET_KEYS})["']?\\s*[:=]\\s*["']?)[^"'\\s,}\\]]+`, "gi"), "$1[redacted]")
    .slice(0, 400);
}

const MESSAGE_KEYS = ["message", "error_message", "error", "detail", "details", "reason", "description", "title", "text"];

function textFrom(value: unknown, depth = 0): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (!value || depth > 3) return null;
  if (Array.isArray(value)) {
    const parts = value.map((item) => textFrom(item, depth + 1)).filter((item): item is string => Boolean(item));
    return parts.length ? parts.join("; ") : null;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of MESSAGE_KEYS) {
      const found = textFrom(record[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/**
 * The human-readable reason Post for Me / the network gave for a failed result, e.g.
 * "Failed to process video", "Twitter 403 duplicate content", "Please reduce the amount of data".
 * Accepts strings, {message}, {error:{message}}, arrays and falls back to compact JSON.
 */
export function failureText(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    const text = textFrom(candidate);
    if (text) return redactUpstream(text);
  }
  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object") {
      try {
        const json = JSON.stringify(candidate);
        if (json !== "{}" && json !== "[]") return redactUpstream(json);
      } catch {
        /* ignore */
      }
    }
  }
  return null;
}

export const GENERIC_FAILURE = "The network rejected this post without giving a reason.";
