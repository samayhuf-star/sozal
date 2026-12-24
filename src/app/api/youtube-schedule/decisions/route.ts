import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, withApi } from "@/lib/api-error";
import { getCurrentUser, isSameOriginRequest, userIsAdmin } from "@/lib/auth";
import { applyAction, cleanHashtags } from "@/lib/youtube/decisions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const keys = z.array(z.string().min(3).max(140)).min(1).max(200);
const thumb = z.union([z.literal(""), z.string().max(500).url().refine((value) => /^https?:\/\//i.test(value), "Use an http(s) image URL.")]).nullable().optional();

const body = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["approve", "remove", "reset"]), keys, note: z.string().max(500).optional() }),
  z.object({ action: z.literal("optimize"), keys }),
  z.object({ action: z.literal("undo-optimize"), keys }),
  z.object({
    action: z.literal("reschedule"),
    keys,
    request: z.union([z.object({ mode: z.literal("shift"), days: z.number().min(-365).max(365) }), z.object({ mode: z.literal("set"), at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/) })]),
  }),
  z.object({
    action: z.literal("edit"),
    key: z.string().min(3).max(140),
    title: z.string().max(150).optional(),
    description: z.string().max(5000).optional(),
    hashtags: z.array(z.string().max(40)).max(30).optional(),
    tags: z.array(z.string().max(100)).max(60).optional(),
    thumbnailUrl: thumb,
    publishAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable().optional(),
  }),
]);

/**
 * Samay Approval Gate: Approve / Remove / Reset, bulk Reschedule and Edit for YouTube Schedule videos.
 * Admin only. Nothing here publishes anything: it records the decision (and unschedules on Remove).
 */
export const POST = withApi(async (request: Request) => {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Cross-site request blocked.");
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to manage the YouTube schedule.");
  if (!userIsAdmin(user)) return apiError("FORBIDDEN", "Only Samay can approve or change YouTube videos.");
  const parsed = body.parse(await request.json());
  const input = parsed.action === "edit" ? { ...parsed, hashtags: parsed.hashtags ? cleanHashtags(parsed.hashtags) : undefined } : parsed;
  const results = await applyAction(user.id, input);
  return NextResponse.json({ ok: results.every((result) => result.ok), results }, { headers: { "Cache-Control": "private, no-store" } });
});
