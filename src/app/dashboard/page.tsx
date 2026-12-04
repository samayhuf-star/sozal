import { ActivityFeed, type FeedCard } from "@/components/activity-feed";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { platformById } from "@/lib/platforms";
import { dayKey, formatInZone } from "@/lib/time";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return null;
  const workspace = current.workspace;
  const params = await searchParams;
  const posts = await prisma.post.findMany({
    where: { workspaceId: workspace.id, status: { not: "PUBLISHING" } },
    orderBy: { updatedAt: "desc" },
    take: 250,
    include: {
      targets: { include: { socialAccount: true } },
      media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
    },
  });

  const owner = await prisma.workspaceMember.findFirst({
    where: { workspaceId: workspace.id, role: "OWNER" },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { email: true } } },
  });
  const ownerEmail = owner?.user.email ?? "";

  const today = dayKey(new Date(), workspace.timezone);
  const cards: FeedCard[] = posts
    .filter((post) => post.status !== "DRAFT" || post.scheduledAt)
    .map((post) => {
      const when = post.publishedAt ?? post.scheduledAt ?? post.updatedAt;
      const day = dayKey(when, workspace.timezone);
      const network = platformById(post.targets[0]?.socialAccount.platform ?? "")?.label ?? "Sozal";
      const destinations = post.targets.map((target) => {
        const account = target.socialAccount;
        const handle = account.username ? (account.username.startsWith("@") ? account.username : `@${account.username}`) : "";
        return {
          platform: platformById(account.platform)?.label ?? account.platform,
          account: account.displayName || handle,
          handle: account.displayName && handle ? handle : "",
          email: account.linkedEmail ?? (account.username.includes("@") && account.username.includes(".") ? account.username.replace(/^@/, "") : ownerEmail),
        };
      });
      const title = (post.title || post.caption || "Untitled").replace(/\s+/g, " ").slice(0, 88);
      const failed = post.status === "FAILED" || post.status === "PARTIAL";
      const published = post.status === "PUBLISHED";
      return {
        id: post.id,
        title,
        subline: failed
          ? (post.failureReason || "The network rejected this one.").replace(/\s*Retry from the post page\.?/i, "")
          : published
            ? "Published"
            : post.status === "DRAFT"
              ? "Waiting for approval"
              : `Scheduled for ${formatInZone(post.scheduledAt ?? when, workspace.timezone)}`,
        network,
        destinations,
        time: relative(when),
        day: day === today ? "Today" : formatInZone(when, workspace.timezone, { hour: undefined, minute: undefined, month: "short", day: "numeric" }),
        kind: failed ? "failed" : published ? "published" : "pending",
        media: post.media.map((item) => ({
          id: item.mediaAsset.id,
          url: item.mediaAsset.publicUrl ?? `/api/media/file/${item.mediaAssetId}`,
          kind: item.mediaAsset.kind,
          contentType: item.mediaAsset.contentType,
        })),
      };
    });

  cards.sort((a, b) => Number(a.kind === "published") - Number(b.kind === "published"));

  return <ActivityFeed cards={cards} canEdit={hasRole(current.role, "EDITOR")} network={params.network} />;
}

function relative(date: Date) {
  const delta = date.getTime() - Date.now();
  const abs = Math.abs(delta);
  const future = delta > 0;
  const mins = Math.round(abs / 60000);
  if (mins < 1) return future ? "soon" : "just now";
  if (mins < 60) return future ? `in ${mins}m` : `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 36) return future ? `in ${hours}h` : `${hours}h ago`;
  const days = Math.round(hours / 24);
  return future ? `in ${days}d` : `${days}d ago`;
}
