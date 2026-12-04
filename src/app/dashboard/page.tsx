import { ActivityFeed, type FeedCard } from "@/components/activity-feed";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { platformById } from "@/lib/platforms";
import { dayKey, formatInZone } from "@/lib/time";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const user = await requireUser();
  const { current, all, scope } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  const zones = new Map(scope.map((member) => [member.workspaceId, member.workspace]));
  const posts = await prisma.post.findMany({
    where: { workspaceId: { in: scope.map((member) => member.workspaceId) }, status: { not: "PUBLISHING" } },
    orderBy: { updatedAt: "desc" },
    take: 40,
    include: { targets: { include: { socialAccount: true } } },
  });

  const cards: FeedCard[] = posts
    .filter((post) => post.status !== "DRAFT" || post.scheduledAt)
    .map((post) => {
      const workspace = zones.get(post.workspaceId) ?? current.workspace;
      const today = dayKey(new Date(), workspace.timezone);
      const when = post.publishedAt ?? post.scheduledAt ?? post.updatedAt;
      const day = dayKey(when, workspace.timezone);
      const network = platformById(post.targets[0]?.socialAccount.platform ?? "")?.label ?? "Sozal";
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
        brand: all ? workspace.name : undefined,
        time: relative(when),
        day: day === today ? "Today" : formatInZone(when, workspace.timezone, { hour: undefined, minute: undefined, month: "short", day: "numeric" }),
        kind: failed ? "failed" : published ? "published" : "pending",
      };
    });

  cards.sort((a, b) => Number(a.kind === "published") - Number(b.kind === "published"));

  return <ActivityFeed cards={cards} canEdit={scope.some((member) => hasRole(member.role, "EDITOR"))} network={params.network} />;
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
