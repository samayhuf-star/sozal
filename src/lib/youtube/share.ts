import "server-only";

import { storeApiMedia } from "@/lib/api-media";
import { writePost } from "@/lib/api-posts";
import { prisma } from "@/lib/db";
import { notifyWorkspace } from "@/lib/notifications";
import { PAGE_TIMEOUT_MS, RSS_TIMEOUT_MS, ytFetch } from "@/lib/youtube/channel";
import { parseRssEntries } from "@/lib/youtube/public-videos";
import { APPROVED_BEFORE_AUTO, newVideos, SHARE_PLATFORMS, shareCaption } from "@/lib/youtube/share-rules";

async function feed(channelId: string) {
  const rss = await ytFetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, RSS_TIMEOUT_MS);
  if (rss?.status !== 200) throw new Error(`YouTube's video feed answered ${rss?.status ?? "nothing"}.`);
  return parseRssEntries(rss.text);
}

/** YouTube keeps /shorts/ID for Shorts and redirects it to the watch page for long videos. Null when it can't be told. */
async function videoKind(id: string): Promise<"short" | "long" | "upcoming" | null> {
  try {
    const response = await fetch(`https://www.youtube.com/shorts/${id}`, { method: "HEAD", redirect: "manual", cache: "no-store", headers: { Cookie: "CONSENT=YES+1; SOCS=CAI" }, signal: AbortSignal.timeout(RSS_TIMEOUT_MS) });
    if (response.status === 200) return "short";
    if (response.status < 300 || response.status >= 400 || !/\/watch/.test(response.headers.get("location") ?? "")) return null;
  } catch {
    return null;
  }
  const page = await ytFetch(`https://www.youtube.com/watch?v=${id}`, PAGE_TIMEOUT_MS);
  return page && /"isUpcoming":true/.test(page.text) ? "upcoming" : "long";
}

async function thumbnail(id: string) {
  for (const name of ["maxresdefault", "hqdefault"]) {
    const response = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (response?.ok) return Buffer.from(await response.arrayBuffer());
  }
  throw new Error("The video's thumbnail could not be loaded.");
}

/** Turn sharing on. Everything already on the channel is left alone; only later videos are shared. */
export async function startSharing(workspaceId: string, channelId: string) {
  await prisma.workspace.update({ where: { id: workspaceId }, data: { shareVideosChannelId: channelId, shareVideosSince: new Date() } });
}

export async function stopSharing(workspaceId: string) {
  await prisma.workspace.update({ where: { id: workspaceId }, data: { shareVideosChannelId: null, shareVideosSince: null } });
}

/** Look for new long videos on every channel with sharing on, and make one link post per video. */
export async function shareNewVideos(): Promise<{ shared: number; skipped: number }> {
  const result = { shared: 0, skipped: 0 };
  const brands = await prisma.workspace.findMany({ where: { shareVideosChannelId: { not: null }, shareVideosSince: { not: null } } });
  for (const brand of brands) {
    try {
      const entries = await feed(brand.shareVideosChannelId!);
      const seen = new Set((await prisma.youtubeShare.findMany({ where: { workspaceId: brand.id, videoId: { in: entries.map((entry) => entry.id) } }, select: { videoId: true } })).map((row) => row.videoId));
      for (const entry of newVideos(entries, brand.shareVideosSince!, seen)) {
        const kind = await videoKind(entry.id);
        // Not live yet, or YouTube did not say: look again next time.
        if (!kind || kind === "upcoming") continue;
        const already = kind === "long" && (await prisma.postTarget.count({ where: { platformUrl: { contains: entry.id }, post: { workspaceId: brand.id, targets: { some: { socialAccount: { platform: { in: SHARE_PLATFORMS } } } } } } })) > 0;
        const skip = kind === "short" || already;
        // Claimed before the post is made, so two runs can never share the same video twice.
        const claim = await prisma.youtubeShare.create({ data: { workspaceId: brand.id, videoId: entry.id, title: entry.title.slice(0, 200), status: skip ? "SKIPPED" : "SHARED" } }).catch(() => null);
        if (!claim) continue;
        if (skip) {
          result.skipped += 1;
          continue;
        }
        try {
          const postId = await makeSharePost(brand, entry);
          await prisma.youtubeShare.update({ where: { id: claim.id }, data: { postId } });
          result.shared += 1;
        } catch (error) {
          await prisma.youtubeShare.delete({ where: { id: claim.id } });
          throw error;
        }
      }
    } catch (error) {
      console.error("[sozal] share new videos", brand.id, error instanceof Error ? error.message : error);
    }
  }
  return result;
}

async function makeSharePost(brand: { id: string; timezone: string; primaryUrl: string | null; brandHashtags: string[] }, entry: { id: string; title: string }) {
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId: brand.id, platform: { in: SHARE_PLATFORMS }, health: { in: ["HEALTHY", "EXPIRING"] }, disconnectedAt: null, postformeAccountId: { not: null } },
    select: { id: true, platform: true },
  });
  if (!accounts.length) throw new Error("No connected account can take link posts.");
  const stored = await storeApiMedia({ workspaceId: brand.id, filename: `youtube-${entry.id}.jpg`, contentType: "image/jpeg", body: await thumbnail(entry.id) });
  if (!stored.ok) throw new Error(stored.error);
  const { caption, short } = shareCaption({ title: entry.title, videoId: entry.id, site: brand.primaryUrl, hashtags: brand.brandHashtags });
  const earlier = await prisma.youtubeShare.findMany({ where: { workspaceId: brand.id, status: "SHARED", postId: { not: null } }, select: { postId: true } });
  const approved = await prisma.post.count({ where: { id: { in: earlier.map((row) => row.postId!) }, approvedAt: { not: null } } });
  const auto = approved >= APPROVED_BEFORE_AUTO;
  const made = await writePost({
    workspaceId: brand.id,
    title: entry.title.slice(0, 150),
    caption,
    timezone: brand.timezone,
    scheduledAt: new Date(Date.now() + (auto ? 5 : 120) * 60_000).toISOString(),
    intent: auto ? "schedule" : "draft",
    accountIds: accounts.map((account) => account.id),
    overrides: accounts.filter((account) => account.platform === "X" || account.platform === "THREADS").map((account) => ({ accountId: account.id, caption: short })),
    mediaIds: [stored.media.id],
  });
  if (!made.ok || !made.post) throw new Error(made.ok ? "The post was not saved." : made.error);
  if (!auto) {
    await notifyWorkspace(brand.id, { kind: "APPROVAL_DUE", severity: "info", title: "New video ready to share", body: `${entry.title.slice(0, 120)}: approve it in the Queue to post the link.`, actionUrl: "/dashboard", actionLabel: "Approve", dedupeKey: `share:${entry.id}` });
  }
  return made.post.id;
}
