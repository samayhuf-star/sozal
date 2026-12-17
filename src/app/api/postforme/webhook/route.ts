import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";

import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { notifyWorkspace } from "@/lib/notifications";
import { platformById } from "@/lib/platforms";
import { failureText } from "@/lib/postforme/error-text";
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

  await prisma.inboundEvent.create({ data: { id, source: "postforme" } });
  const data = payload.data ?? {};
  const event = payload.event_type ?? "";
  const remotePostId = stringValue(data.social_post_id ?? data.post_id ?? data.id);
  const accountId = stringValue(data.social_account_id ?? data.account_id);
  const statusText = stringValue(data.status)?.toLowerCase() ?? "";

  if (event.includes("account")) {
    if (accountId) {
      const health = statusText.includes("disconnect") || statusText.includes("reconnect") ? "RECONNECT" : "HEALTHY";
      const before = await prisma.socialAccount.findMany({
        where: { postformeAccountId: accountId },
        select: { workspaceId: true, platform: true, username: true, health: true },
      });
      await prisma.socialAccount.updateMany({
        where: { postformeAccountId: accountId },
        data: { health, healthDetail: statusText || event, healthCheckedAt: new Date() },
      });
      if (health !== "HEALTHY") {
        for (const row of before.filter((account) => account.health !== health)) {
          const network = platformById(row.platform)?.label ?? row.platform;
          await notifyWorkspace(row.workspaceId, {
            kind: "ACCOUNT_DISCONNECTED",
            severity: "error",
            title: `${network} @${row.username.replace(/^@/, "")} needs reconnecting`,
            body: "Post for Me reported the connection as broken. Scheduled posts to it will fail until you reconnect.",
            actionUrl: "/dashboard/accounts",
            actionLabel: "Reconnect",
            dedupeKey: `health:${row.workspaceId}:${row.platform}:${row.username}:${health}`,
          });
        }
      }
    }
    return NextResponse.json({ ok: true });
  }

  if (remotePostId) {
    const post = await prisma.post.findFirst({ where: { postformePostId: remotePostId } });
    if (post) {
      const failed = statusText.includes("fail") || statusText.includes("error");
      const success = statusText.includes("success") || statusText.includes("publish");
      await applyResults(post.id, remotePostId, [
        {
          accountId,
          status: failed ? "failed" : success ? "success" : "pending",
          error: failed ? failureText(data.error, data.error_message, data.details, data.message) : null,
          platformUrl: stringValue(data.platform_url ?? data.url),
        },
      ]);
    }
  }

  return NextResponse.json({ ok: true });
});

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
