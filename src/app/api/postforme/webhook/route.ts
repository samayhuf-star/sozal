import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";

import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { recordRemoteStatus } from "@/lib/account-health-check";
import { remoteResults } from "@/lib/postforme/live";
import { applyResults } from "@/lib/publishing";
import { withApi } from "@/lib/api-error";

export const POST = withApi(async (request: Request) => {
  const secret = env("POSTFORME_WEBHOOK_SECRET");
  const header = request.headers.get("post-for-me-webhook-secret") ?? "";
  if (!secret || !safeEqual(header, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await request.text();
  const id = createHash("sha256").update(raw).digest("hex");
  const seen = await prisma.inboundEvent.findUnique({ where: { id } });
  if (seen) return NextResponse.json({ ok: true, duplicate: true });

  let payload: { event_type?: string; data?: Record<string, unknown> } = {};
  try {
    payload = JSON.parse(raw) as typeof payload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // An error in here answers 500, and Post for Me delivers the event again. So it counts as seen only once it is handled;
  // the same event handled twice changes nothing.
  await handle(payload.event_type ?? "", payload.data ?? {});
  await prisma.inboundEvent.create({ data: { id, source: "postforme" } }).catch(() => undefined);
  return NextResponse.json({ ok: true });
});

/** Field names as documented in https://docs.postforme.dev (SocialPostResultDto and SocialAccountDto). */
async function handle(event: string, data: Record<string, unknown>) {
  if (event === "social.post.result.created") {
    const remotePostId = stringValue(data.post_id);
    const post = remotePostId ? await prisma.post.findFirst({ where: { postformePostId: remotePostId } }) : null;
    if (!post || !remotePostId) return;
    const results = remoteResults([data], remotePostId).filter((result) => result.status !== "pending");
    if (results.length > 0) await applyResults(post.id, remotePostId, results);
  } else if (event === "social.account.created" || event === "social.account.updated") {
    const accountId = stringValue(data.id);
    const status = stringValue(data.status);
    if (accountId && status) await recordRemoteStatus(accountId, { status, tokenExpiresAt: stringValue(data.access_token_expires_at) });
  }
  // The other post events say nothing about how each account went.
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
