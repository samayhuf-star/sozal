/** Pure cursor helper for Post for Me list endpoints (no server-only import, unit tested). */

/**
 * Next-page cursor from a Post for Me list response.
 * Accounts use `next_cursor`; feeds (/v1/social-account-feeds/{id}) return `meta.cursor` plus `meta.has_more`.
 */
export function nextCursor(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const meta = record.meta && typeof record.meta === "object" ? (record.meta as Record<string, unknown>) : {};
  const paging = record.paging && typeof record.paging === "object" ? (record.paging as Record<string, unknown>) : {};
  const value = record.next_cursor ?? record.nextCursor ?? meta.next_cursor ?? paging.next;
  if (typeof value === "string" && value) return value;
  if (meta.has_more === true && meta.cursor !== undefined && meta.cursor !== null && meta.cursor !== "") return String(meta.cursor);
  return null;
}
