import "server-only";

import { hashValue, safeEqual } from "@/lib/auth";

export type ConfirmedAction = { type: "delete_posts" | "unschedule_posts" | "schedule_batch"; ids: string[]; taskId: string | null };

const TTL_MS = 30 * 60_000;

/** Sign the exact change so the browser can approve it but cannot alter it. */
export function signAction(userId: string, action: ConfirmedAction) {
  const body = Buffer.from(JSON.stringify({ ...action, u: userId, e: Date.now() + TTL_MS })).toString("base64url");
  return `${body}.${hashValue(`assistant:${body}`)}`;
}

export function readAction(userId: string, token: string): ConfirmedAction | null {
  const [body, signature] = token.split(".");
  if (!body || !signature || !safeEqual(signature, hashValue(`assistant:${body}`))) return null;
  const value = JSON.parse(Buffer.from(body, "base64url").toString()) as ConfirmedAction & { u: string; e: number };
  return value.u === userId && value.e > Date.now() ? { type: value.type, ids: value.ids, taskId: value.taskId } : null;
}
