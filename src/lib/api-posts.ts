import "server-only";

import { resolveDisconnectedTargets } from "@/lib/account-replacement";
import { automaticTargetAccounts } from "@/lib/auto-targets";
import { prisma } from "@/lib/db";
import { rollUsagePeriod } from "@/lib/limits";
import { findRepeats, REPEAT_DAYS } from "@/lib/repeat-post";
import { publishPost, schedulePostJob } from "@/lib/publishing";
import { zonedInputToUtc } from "@/lib/time";

export type PostIntent = "draft" | "schedule" | "now";

/** `accountIds` from an API request: the accounts asked for, or automatic targeting when none are given. */
export function requestedAccounts(value: unknown): { accountIds: string[]; autoTargets: boolean } | { error: string } {
  if (value !== undefined && value !== null && !Array.isArray(value)) return { error: "accountIds must be a list of account ids." };
  const accountIds = [...new Set((value ?? []).map(String))];
  return { accountIds, autoTargets: accountIds.length === 0 };
}

export async function writePost(input: {
  workspaceId: string;
  authorId?: string | null;
  postId?: string;
  title?: string;
  caption: string;
  timezone?: string;
  scheduledLocal?: string;
  scheduledAt?: string;
  intent: PostIntent;
  /** Server-side automatic creation expands to all currently healthy matching accounts. */
  autoTargets?: boolean;
  /** An existing post keeps the accounts it has, with their own captions and links. Only a post without any falls back to autoTargets. */
  keepTargets?: boolean;
  /** Made by an API client: a dated draft is scheduled at once when the brand approves automatic posts. Implied by autoTargets. */
  autoApprove?: boolean;
  /** Stay a draft even when the brand approves automatic posts: the user was promised a review. */
  keepDraft?: boolean;
  accountIds: string[];
  overrides?: { accountId: string; caption: string }[];
  mediaIds?: string[];
}) {
  const workspace = await prisma.workspace.findUnique({ where: { id: input.workspaceId } });
  if (!workspace) return { ok: false as const, error: "Brand not found.", status: 404 };

  const caption = (input.caption ?? "").trim();
  const title = input.title?.trim() || null;
  const mediaIds = input.mediaIds ?? [];
  const overrides = input.overrides ?? [];

  const intent = !input.keepDraft && (input.autoTargets || input.autoApprove) && workspace.autopilotAutoApprove && input.intent === "draft" && caption.length > 0 && (input.scheduledAt || input.scheduledLocal)
    ? "schedule"
    : input.intent;

  if (caption.length === 0 && input.intent !== "draft") return { ok: false as const, error: "Write a caption before publishing.", status: 400 };
  if (caption.length > 10000) return { ok: false as const, error: "Caption is too long.", status: 400 };
  if (input.accountIds.length === 0 && input.intent !== "draft" && !input.autoTargets) {
    return { ok: false as const, error: "Select at least one account.", status: 400 };
  }

  const existing = input.postId
    ? await prisma.post.findFirst({ where: { id: input.postId, workspaceId: workspace.id } })
    : null;
  if (input.postId && !existing) return { ok: false as const, error: "That post is no longer here.", status: 404 };
  if (existing && (existing.status === "PUBLISHED" || existing.status === "PUBLISHING")) {
    return { ok: false as const, error: "This post has already been sent.", status: 409 };
  }
  if (existing && existing.status === "PARTIAL") {
    // Some accounts already have this post live. Re-saving would recreate every target and post it again there.
    return { ok: false as const, error: "Part of this post is already live. Retry it to resend only the failed accounts.", status: 409 };
  }

  const keep = Boolean(input.keepTargets && existing && (await prisma.postTarget.count({ where: { postId: existing.id } })) > 0);
  const autoTargets = Boolean(input.autoTargets) && !keep;
  if (keep && intent !== "draft") {
    // An account that was connected again under a new row counts as connected.
    await resolveDisconnectedTargets(existing!.id);
    const usable = await prisma.postTarget.count({
      where: { postId: existing!.id, socialAccount: { workspaceId: workspace.id, health: { not: "DISCONNECTED" } } },
    });
    if (usable === 0) return { ok: false as const, error: "None of this post's accounts is connected. Reconnect one or choose other accounts.", status: 400 };
  }

  // Drafts too: a draft saved with another brand's account would go there once it is approved.
  if (!keep && !autoTargets && (await prisma.socialAccount.count({ where: { id: { in: input.accountIds }, workspaceId: workspace.id } })) !== input.accountIds.length) {
    return { ok: false as const, error: "One of the accounts does not belong to this brand.", status: 400 };
  }
  const accounts = keep || autoTargets ? [] : await prisma.socialAccount.findMany({
    where: { id: { in: input.accountIds }, workspaceId: workspace.id, health: { not: "DISCONNECTED" } },
  });
  if (accounts.length !== input.accountIds.length && intent !== "draft" && !keep && !autoTargets) {
    return { ok: false as const, error: "One of the selected accounts is not connected.", status: 400 };
  }

  const media = mediaIds.length
    ? await prisma.mediaAsset.findMany({ where: { id: { in: mediaIds }, workspaceId: workspace.id, status: "ready" } })
    : [];
  if (media.length !== mediaIds.length) return { ok: false as const, error: "One of the files is still uploading.", status: 400 };
  const videos = media.filter((item) => item.kind === "VIDEO");
  const images = media.filter((item) => item.kind === "IMAGE");
  if (videos.length > 1) return { ok: false as const, error: "A post can include one video.", status: 400 };
  if (videos.length && images.length) return { ok: false as const, error: "Use images or a video, not both.", status: 400 };

  const automaticAccounts = autoTargets
    ? await automaticTargetAccounts(workspace.id, media.map((item) => item.kind))
    : null;
  const accountIds = automaticAccounts?.map((account) => account.id) ?? input.accountIds;
  if (intent !== "draft" && !keep && accountIds.length === 0) {
    return { ok: false as const, error: "No healthy connected account accepts this media type.", status: 400 };
  }

  const timezone = input.timezone || workspace.timezone;
  let scheduledAt: Date | null = null;
  if (intent === "now") scheduledAt = new Date();
  if (intent === "schedule") {
    if (input.scheduledAt) {
      scheduledAt = new Date(input.scheduledAt);
    } else if (input.scheduledLocal) {
      scheduledAt = zonedInputToUtc(input.scheduledLocal, timezone);
    }
    if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
      return { ok: false as const, error: "Pick a date and time.", status: 400 };
    }
    if (scheduledAt.getTime() < Date.now() + 30_000) {
      return { ok: false as const, error: "Schedule at least a minute ahead, or use intent=now.", status: 400 };
    }
  }
  if (intent === "draft" && (input.scheduledAt || input.scheduledLocal)) {
    scheduledAt = input.scheduledAt
      ? new Date(input.scheduledAt)
      : zonedInputToUtc(input.scheduledLocal!, timezone);
  }

  if (intent !== "draft" && !existing?.countedAt) {
    await rollUsagePeriod(workspace.id, workspace.timezone);
  }

  const status = intent === "draft" ? "DRAFT" : "SCHEDULED";
  const post = existing
    ? await prisma.post.update({
        where: { id: existing.id },
        data: {
          title,
          caption,
          timezone,
          scheduledAt,
          status,
          failureReason: null,
          // A failed post keeps its old Post for Me id; publishPost only claims posts without one,
          // so leaving it set made "publish again" a silent no-op.
          postformePostId: null,
          authorId: input.authorId ?? existing.authorId,
        },
      })
    : await prisma.post.create({
        data: {
          workspaceId: workspace.id,
          authorId: input.authorId ?? null,
          title,
          caption,
          timezone,
          scheduledAt,
          status,
        },
      });

  if (keep) {
    await prisma.postTarget.updateMany({
      where: { postId: post.id, status: { in: ["PENDING", "SCHEDULED", "FAILED"] } },
      data: { status: status === "DRAFT" ? "PENDING" : "SCHEDULED", failureReason: null },
    });
    for (const item of overrides) {
      await prisma.postTarget.updateMany({ where: { postId: post.id, socialAccountId: item.accountId }, data: { captionOverride: item.caption.trim() || null } });
    }
  } else await prisma.postTarget.deleteMany({ where: { postId: post.id } });
  if (!keep && accountIds.length) {
    await prisma.postTarget.createMany({
      data: accountIds.map((accountId) => ({
        postId: post.id,
        socialAccountId: accountId,
        captionOverride: overrides.find((item) => item.accountId === accountId)?.caption?.trim() || null,
        status: status === "DRAFT" ? "PENDING" : "SCHEDULED",
      })),
    });
  }
  await prisma.postMedia.deleteMany({ where: { postId: post.id } });
  if (media.length) {
    await prisma.postMedia.createMany({
      data: mediaIds.map((mediaAssetId, sortOrder) => ({ postId: post.id, mediaAssetId, sortOrder })),
    });
  }

  if (intent !== "draft" && !existing?.countedAt) {
    await prisma.post.update({ where: { id: post.id }, data: { countedAt: new Date() } });
    await prisma.workspace.update({ where: { id: workspace.id }, data: { postsThisPeriod: { increment: 1 } } });
  }

  if (status === "SCHEDULED" && scheduledAt) {
    if (intent === "now") {
      const handed = await publishPost(post.id);
      if (!handed) {
        const after = await prisma.post.findUnique({ where: { id: post.id }, select: { status: true } });
        if (after?.status !== "PUBLISHING" && after?.status !== "PUBLISHED") {
          console.error("[sozal] publish now did nothing", post.id, after?.status);
          return { ok: false as const, error: "The post was saved but could not be sent. Open it and try Publish again.", status: 500 };
        }
      }
    } else await schedulePostJob(post.id, scheduledAt);
  }

  const fresh = await prisma.post.findUnique({
    where: { id: post.id },
    include: { targets: true, media: true },
  });
  // A warning only, never a block: reposting the same text can be on purpose.
  const warnings: string[] = [];
  if (intent !== "draft" && caption && fresh) {
    try {
      const mine = fresh.targets.map((target) => target.socialAccountId);
      const since = new Date(Date.now() - REPEAT_DAYS * 86_400_000);
      const recent = await prisma.post.findMany({
        where: { workspaceId: workspace.id, id: { not: post.id }, status: { in: ["SCHEDULED", "PUBLISHING", "PUBLISHED", "PARTIAL"] }, scheduledAt: { gte: since } },
        select: { id: true, caption: true, targets: { select: { socialAccountId: true } } },
        take: 200,
      });
      const repeats = findRepeats(caption, mine, recent.map((item) => ({ id: item.id, caption: item.caption, accountIds: item.targets.map((target) => target.socialAccountId) })));
      if (repeats.length) warnings.push(`This reads almost the same as ${repeats.length === 1 ? "an earlier post" : `${repeats.length} earlier posts`} on the same account in the last ${REPEAT_DAYS} days.`);
    } catch (error) {
      console.error("[sozal] repeat check", error instanceof Error ? error.message : error);
    }
  }
  return { ok: true as const, post: fresh, warnings };
}
