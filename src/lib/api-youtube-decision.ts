import { z } from "zod";

import { jsonError, jsonOk, requireApiAuth } from "@/lib/api-auth";
import { principalActorId, principalIsAdmin } from "@/lib/api-permissions";
import { applyAction, cleanHashtags } from "@/lib/youtube/decisions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const keys = z.array(z.string().min(3).max(140)).min(1).max(200);
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Use YYYY-MM-DDTHH:MM (BDT).");
const thumb = z.union([z.literal(""), z.string().max(500).url().refine((value) => /^https?:\/\//i.test(value), "Use an http(s) image URL.")]).nullable().optional();

export const decisionBody = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["approve", "remove", "reset"]), keys, note: z.string().max(500).optional() }),
  z.object({
    action: z.literal("reschedule"),
    keys,
    request: z.union([z.object({ mode: z.literal("shift"), days: z.number().min(-365).max(365) }), z.object({ mode: z.literal("set"), at: localTime })]),
  }),
  z.object({
    action: z.literal("edit"),
    key: z.string().min(3).max(140),
    title: z.string().max(150).optional(),
    description: z.string().max(5000).optional(),
    hashtags: z.array(z.string().max(40)).max(30).optional(),
    tags: z.array(z.string().max(100)).max(60).optional(),
    thumbnailUrl: thumb,
    publishAt: localTime.nullable().optional(),
  }),
]);

/**
 * Shared by POST /api/v1/schedules/youtube/decision, PATCH /api/v1/schedules/youtube and
 * PATCH /api/v1/schedules/youtube/[key]. Uses the same applyAction helper as the YouTube Schedule page.
 * Admin only (same rule as the page). Records decisions and edits; publishes nothing itself.
 */
export async function runYoutubeDecision(request: Request, pathKey?: string) {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  if (!(await principalIsAdmin(auth.principal))) return jsonError("Only a Sozal admin's token can approve or change YouTube Schedule items.", 403);
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError("invalid json", 400);
  }
  if (pathKey && raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    raw = obj.action === "edit" || obj.action === undefined ? { ...obj, action: "edit", key: pathKey } : { ...obj, keys: [pathKey] };
  }
  const parsed = decisionBody.safeParse(raw);
  if (!parsed.success) {
    return jsonError("validation: " + parsed.error.issues.slice(0, 5).map((i) => (i.path.join(".") || "body") + ": " + i.message).join("; "), 400);
  }
  const input = parsed.data.action === "edit" ? { ...parsed.data, hashtags: parsed.data.hashtags ? cleanHashtags(parsed.data.hashtags) : undefined } : parsed.data;
  const actorId = principalActorId(auth.principal) as string;
  const results = await applyAction(actorId, input);
  const allOk = results.every((result) => result.ok);
  return jsonOk({ results }, allOk ? 200 : results.some((r) => r.ok) ? 207 : 422);
}
