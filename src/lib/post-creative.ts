import "server-only";

import { audit } from "@/lib/audit";
import { inferBrandType, selectLinks } from "@/lib/autopilot/brand-plan";
import { buildCreativeSpec, hashSeed } from "@/lib/creative/spec";
import { renderCreative } from "@/lib/creative/render";
import { storeApiMedia } from "@/lib/api-media";
import { prisma } from "@/lib/db";
import { swapPostMedia } from "@/lib/post-media";
import { creativeFromCaption, currentFormat, formatSwitch, isChangeable } from "@/lib/post-change";

export async function brandProfileOf(workspaceId: string) {
  const [workspace, accounts] = await Promise.all([
    prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } }),
    prisma.socialAccount.findMany({ where: { workspaceId, disconnectedAt: null }, select: { platform: true } }),
  ]);
  return { ...workspace, notes: "", connectedPlatforms: accounts.map((account) => account.platform) };
}

/**
 * Re-render a post's visual with the creative renderer and swap it in as an edit (draft or scheduled posts only).
 * mode "regenerate" keeps the current format; "GIF" / "REEL" switches it. The old media stays in the library and
 * is recorded in the audit log so the change can be undone.
 */
export async function renderPostCreative(input: { postId: string; mode: "regenerate" | "GIF" | "REEL"; actorId: string }) {
  const post = await prisma.post.findUnique({
    where: { id: input.postId },
    include: { targets: { include: { socialAccount: true } }, media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } } },
  });
  if (!post) throw new Error("That post is gone.");
  if (!isChangeable(post.status)) throw new Error("Only drafts and scheduled posts can be changed.");
  const media = post.media.map((item) => item.mediaAsset);
  const was = currentFormat(media);
  const format: "GIF" | "REEL" = input.mode === "regenerate" ? (was === "GIF" ? "GIF" : "REEL") : input.mode;
  const platforms = post.targets.map((target) => target.socialAccount.platform);
  const rule = formatSwitch(format, platforms);
  if (!rule.allowed) throw new Error(rule.reason ?? "That format isn't allowed for these accounts.");

  const profile = await brandProfileOf(post.workspaceId);
  const links = selectLinks(profile, inferBrandType(profile));
  const earlier = await prisma.auditLog.count({ where: { entityType: "post", entityId: post.id, action: "post.change" } });
  const text = creativeFromCaption(post.caption, post.title, format === "GIF" ? 3 : 4);
  const spec = buildCreativeSpec({
    format,
    brand: profile.name,
    hook: text.hook || profile.name,
    tagline: profile.tagline ?? undefined,
    scenes: text.scenes,
    linkText: links.urls[0]?.url,
    seed: hashSeed(`${post.id}|${format}|${earlier}`),
  });
  const rendered = await renderCreative(spec);
  const useGif = rule.output === "gif" && rendered.gif;
  const file = useGif ? { name: "creative.gif", type: "image/gif", body: rendered.gif! } : { name: format === "GIF" ? "creative-loop.mp4" : "creative-reel.mp4", type: "video/mp4", body: rendered.mp4! };
  const stored = await storeApiMedia({ workspaceId: post.workspaceId, filename: file.name, contentType: file.type, body: file.body });
  if (!stored.ok) throw new Error(stored.error);
  const before = media.map((item) => item.id);
  const swapped = await swapPostMedia({ postId: post.id, mediaIds: [stored.media.id], allowedWorkspaceIds: [post.workspaceId], actorId: input.actorId });
  if (!swapped.ok) throw new Error(swapped.error);
  await audit({
    actorId: input.actorId,
    action: "post.change",
    entityType: "post",
    entityId: post.id,
    metadata: { kind: "creative", mode: input.mode, format, engine: rendered.engine, before: { mediaIds: before }, after: { mediaIds: [stored.media.id] } },
  });
  return { postId: post.id, mediaId: stored.media.id, engine: rendered.engine };
}
