"use server";

import { revalidatePath } from "next/cache";

import { actionError, safeAction } from "@/lib/api-error";
import { audit } from "@/lib/audit";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { regenerateCaptionText } from "@/lib/autopilot/high-value";
import { prisma } from "@/lib/db";
import { enqueueCreative } from "@/lib/jobs/queue";
import { captionVariants, currentFormat, formatSwitch, isChangeable, lastUndoableChange } from "@/lib/post-change";
import { brandProfileOf } from "@/lib/post-creative";
import { swapPostMedia } from "@/lib/post-media";
import { platformById } from "@/lib/platforms";
import { extractHashtags } from "@/lib/hashtags";
import { ensureHashtags } from "@/lib/social-copy/generate";
import { platformCopy, withHashtags } from "@/lib/social-copy/platform";

/** Load a post the caller may edit (editor or above in its brand). requireUser applies the email allowlist. */
async function changeContext(postId: string) {
  const user = await requireUser();
  const { memberships } = await resolveWorkspace(user.id);
  const editable = memberships.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId);
  const post = await prisma.post.findFirst({
    where: { id: postId, workspaceId: { in: editable } },
    include: { targets: { include: { socialAccount: true } }, media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } } },
  });
  return { user, post };
}

function refresh(postId: string) {
  for (const path of ["/dashboard", "/dashboard/calendar", "/dashboard/upcoming", `/dashboard/posts/${postId}`]) revalidatePath(path);
}

const notChangeable = () => actionError("VALIDATION", "Only drafts and scheduled posts can be changed.", "A post that is publishing or already sent stays as it is.");

/** Everything the Change dialog shows: caption versions, the brand's media, the formats this post can switch to. */
export async function getChangeOptions(postId: string) {
  return safeAction("getChangeOptions", async () => {
    const { post } = await changeContext(postId);
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.");
    if (!isChangeable(post.status)) return notChangeable();
    const library = await prisma.mediaAsset.findMany({ where: { workspaceId: post.workspaceId, status: "ready" }, orderBy: { createdAt: "desc" }, take: 30 });
    const platforms = post.targets.map((target) => target.socialAccount.platform);
    const history = await prisma.auditLog.findMany({ where: { entityType: "post", entityId: post.id, action: { in: ["post.change", "post.change.undo"] } }, orderBy: { createdAt: "desc" }, take: 50 });
    return {
      ok: true as const,
      caption: post.caption,
      variants: captionVariants({ caption: post.caption, targets: post.targets.map((target) => ({ captionOverride: target.captionOverride, platform: platformById(target.socialAccount.platform)?.label ?? target.socialAccount.platform })) }),
      currentMediaIds: post.media.map((item) => item.mediaAssetId),
      library: library.map((asset) => ({ id: asset.id, kind: asset.kind, filename: asset.filename, url: asset.publicUrl ?? `/api/media/file/${asset.id}`, contentType: asset.contentType })),
      format: currentFormat(post.media.map((item) => item.mediaAsset)),
      switches: (["GIF", "REEL"] as const).map((to) => formatSwitch(to, platforms)),
      canUndo: Boolean(lastUndoableChange(history)),
    };
  });
}

/** Switch the post's caption to one of its existing versions. */
export async function applyCaptionVariant(postId: string, text: string) {
  return safeAction("applyCaptionVariant", async () => {
    const { user, post } = await changeContext(postId);
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.");
    if (!isChangeable(post.status)) return notChangeable();
    const allowed = captionVariants({ caption: post.caption, targets: post.targets.map((target) => ({ captionOverride: target.captionOverride, platform: target.socialAccount.platform })) });
    if (!allowed.some((variant) => variant.text === text.trim())) return actionError("VALIDATION", "That caption isn't one of this post's versions.");
    await prisma.post.update({ where: { id: post.id }, data: { caption: text.trim() } });
    await audit({ actorId: user.id, action: "post.change", entityType: "post", entityId: post.id, metadata: { kind: "caption", before: { caption: post.caption }, after: { caption: text.trim() } } });
    refresh(post.id);
    return { ok: true as const };
  });
}

/** Write a new caption with AI (same quality gate as Autopilot) and save it as the main caption. */
export async function regenerateCaption(postId: string) {
  return safeAction("regenerateCaption", async () => {
    const { user, post } = await changeContext(postId);
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.");
    if (!isChangeable(post.status)) return notChangeable();
    const brand = await brandProfileOf(post.workspaceId);
    const format = currentFormat(post.media.map((item) => item.mediaAsset));
    const result = await regenerateCaptionText({ brand, kind: format === "GIF" ? "GIF" : "VIDEO", avoid: [post.caption], seed: Date.now() % 997 });
    // Keep the post's own hashtags when it has 7 or more; otherwise use the new 7-8 (existing ones first).
    const kept = extractHashtags(post.caption);
    const tags = kept.length >= 7 ? kept.slice(0, 8) : ensureHashtags([...kept, ...result.topicTags], { brand, caption: result.caption });
    const caption = withHashtags(result.caption, tags);
    // Re-apply the per-network captions: accounts that had their own text, plus X, Bluesky and Quora (which need fitting).
    const redo = post.targets.filter((target) => target.captionOverride || ["X", "BLUESKY", "QUORA"].includes(target.socialAccount.platform));
    const newOverrides = redo.map((target) => ({ id: target.id, captionOverride: platformCopy(target.socialAccount.platform, { description: result.caption, hashtags: tags }) }));
    await prisma.$transaction([
      prisma.post.update({ where: { id: post.id }, data: { caption } }),
      ...newOverrides.map((item) => prisma.postTarget.update({ where: { id: item.id }, data: { captionOverride: item.captionOverride } })),
    ]);
    await audit({ actorId: user.id, action: "post.change", entityType: "post", entityId: post.id, metadata: { kind: "caption", ai: true, fromTemplate: result.fromTemplate, before: { caption: post.caption, overrides: redo.map((target) => ({ id: target.id, captionOverride: target.captionOverride })) }, after: { caption } } });
    refresh(post.id);
    return { ok: true as const, caption };
  });
}

/** Swap in media from the brand's library. */
export async function swapPostMediaFromLibrary(postId: string, mediaIds: string[]) {
  return safeAction("swapPostMediaFromLibrary", async () => {
    const { user, post } = await changeContext(postId);
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.");
    if (!isChangeable(post.status)) return notChangeable();
    const before = post.media.map((item) => item.mediaAssetId);
    const result = await swapPostMedia({ postId: post.id, mediaIds, allowedWorkspaceIds: [post.workspaceId], actorId: user.id });
    if (!result.ok) return actionError("VALIDATION", result.error);
    await audit({ actorId: user.id, action: "post.change", entityType: "post", entityId: post.id, metadata: { kind: "media", before: { mediaIds: before }, after: { mediaIds } } });
    refresh(post.id);
    return { ok: true as const };
  });
}

/** Re-render the visual (same format) or switch GIF <-> Reel. Runs in the background queue, one render at a time. */
export async function requestCreative(postId: string, mode: "regenerate" | "GIF" | "REEL") {
  return safeAction("requestCreative", async () => {
    const { user, post } = await changeContext(postId);
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.");
    if (!isChangeable(post.status)) return notChangeable();
    if (mode !== "regenerate") {
      const rule = formatSwitch(mode, post.targets.map((target) => target.socialAccount.platform));
      if (!rule.allowed) return actionError("VALIDATION", rule.reason ?? "That format isn't allowed here.");
    }
    await enqueueCreative({ postId: post.id, mode, actorId: user.id });
    return { ok: true as const };
  });
}

/** Undo the most recent change (caption or media) on this post. */
export async function undoLastChange(postId: string) {
  return safeAction("undoLastChange", async () => {
    const { user, post } = await changeContext(postId);
    if (!post) return actionError("NOT_FOUND", "That post is no longer here.");
    if (!isChangeable(post.status)) return notChangeable();
    const history = await prisma.auditLog.findMany({ where: { entityType: "post", entityId: post.id, action: { in: ["post.change", "post.change.undo"] } }, orderBy: { createdAt: "desc" }, take: 50 });
    const last = lastUndoableChange(history);
    if (!last) return actionError("NOT_FOUND", "Nothing to undo.");
    const before = ((last.metadata ?? {}) as { before?: { caption?: string; mediaIds?: string[]; overrides?: { id: string; captionOverride: string | null }[] } }).before ?? {};
    if (typeof before.caption === "string") await prisma.post.update({ where: { id: post.id }, data: { caption: before.caption } });
    for (const item of before.overrides ?? []) {
      // Only targets of this post (ids come from our own audit log).
      if (post.targets.some((target) => target.id === item.id)) await prisma.postTarget.update({ where: { id: item.id }, data: { captionOverride: item.captionOverride } });
    }
    if (Array.isArray(before.mediaIds)) {
      const result = await swapPostMedia({ postId: post.id, mediaIds: before.mediaIds, allowedWorkspaceIds: [post.workspaceId], actorId: user.id });
      if (!result.ok) return actionError("VALIDATION", result.error);
    }
    await audit({ actorId: user.id, action: "post.change.undo", entityType: "post", entityId: post.id, metadata: { undoOf: last.id } });
    refresh(post.id);
    return { ok: true as const };
  });
}
