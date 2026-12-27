import { Inbox } from "lucide-react";

import { ActivityFeed, type FeedCard, type FeedKind } from "@/components/activity-feed";
import { PublishTabs } from "@/components/publish-tabs";
import { InlineError } from "@/components/inline-error";
import { ScopedEmptyState, upcomingOnOtherBrands } from "@/components/queue-empty";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { bulkAccountsFor } from "@/lib/bulk-accounts";
import { load } from "@/lib/load";
import { platformById } from "@/lib/platforms";
import { queueSection, queueWhere, sortQueue } from "@/lib/post-queue";
import { dayKey, formatInZone } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function DashboardPage(props: { searchParams: Promise<{ network?: string }> }) {
  return (
    <>
      <PublishTabs />
      <QueueContent {...props} />
    </>
  );
}

async function QueueContent({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const user = await requireUser();
  const { current, all, scope, memberships } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  const zones = new Map(scope.map((member) => [member.workspaceId, member.workspace]));
  const scopeIds = scope.map((member) => member.workspaceId);

  const loaded = await load("queue", () =>
    prisma.post.findMany({
      // Not dismissed and not published (published posts live in Post history). PUBLISHING stays visible:
      // future-dated posts already handed to Post for Me sit in PUBLISHING until they're due.
      where: queueWhere(scopeIds),
      orderBy: { updatedAt: "desc" },
      take: 500,
      include: {
        targets: { include: { socialAccount: true } },
        media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
      },
    }),
  );

  if (!loaded.ok) {
    return (
      <InlineError
        title="Couldn't load the queue"
        message={loaded.message}
        hint={loaded.hint ?? "Check your connection and try again."}
        reference={loaded.reference}
        retryHref={params.network ? `/dashboard?network=${encodeURIComponent(params.network)}` : "/dashboard"}
      />
    );
  }

  const youtubeIds = loaded.data.filter((post) => post.targets.some((target) => target.socialAccount.platform === "YOUTUBE" && target.status !== "PUBLISHED")).map((post) => post.id);
  const youtubeApproved = new Set(
    (await prisma.youTubeScheduleDecision.findMany({ where: { postId: { in: youtubeIds }, decision: "APPROVED" }, select: { postId: true } }).catch(() => [])).map((row) => row.postId),
  );
  const now = nowMs();
  const ordered = sortQueue(loaded.data, now);
  const cards: FeedCard[] = ordered.map((post) => {
    const workspace = zones.get(post.workspaceId) ?? current.workspace;
    const today = dayKey(new Date(), workspace.timezone);
    const when = post.publishedAt ?? post.scheduledAt ?? post.updatedAt;
    const day = dayKey(when, workspace.timezone);
    const network = platformById(post.targets[0]?.socialAccount.platform ?? "")?.label ?? "Sozal";
    const destinations = post.targets.map((target) => {
      const account = target.socialAccount;
      const handle = account.username ? (account.username.startsWith("@") ? account.username : `@${account.username}`) : "";
      return {
        platformId: account.platform,
        status: target.status,
        platform: platformById(account.platform)?.label ?? account.platform,
        account: account.displayName || handle,
        handle: account.displayName && handle ? handle : "",
      };
    });
    const title = (post.title || post.caption || "Untitled").replace(/\s+/g, " ").slice(0, 88);

    let kind: FeedKind;
    let subline: string;
    if (post.status === "FAILED" || post.status === "PARTIAL") {
      kind = "failed";
      subline = (post.failureReason || "The network rejected this one.").replace(/\s*Retry from the post page\.?/i, "");
    } else if (post.status === "PUBLISHED") {
      kind = "published";
      subline = post.publishedAt ? `Published ${formatInZone(post.publishedAt, workspace.timezone)}` : "Published";
    } else if (post.status === "PUBLISHING") {
      if (post.scheduledAt && post.scheduledAt.getTime() > now) {
        kind = "handed";
        subline = `Scheduled for ${formatInZone(post.scheduledAt, workspace.timezone)} · handed to Post for Me`;
      } else {
        kind = "publishing";
        subline = "Publishing… waiting for the network to confirm";
      }
    } else if (post.status === "DRAFT") {
      if (post.scheduledAt) {
        kind = "pending";
        subline = `Waiting for approval · planned for ${formatInZone(post.scheduledAt, workspace.timezone)}`;
      } else {
        kind = "draft";
        subline = "Draft · needs a date before it can be scheduled";
      }
    } else {
      kind = "scheduled";
      subline = `Scheduled for ${formatInZone(post.scheduledAt ?? when, workspace.timezone)}`;
    }

    return {
      id: post.id,
      workspaceId: post.workspaceId,
      title,
      subline,
      network,
      brand: workspace.name,
      section: queueSection(post, now),
      ownerRating: post.ownerRating,
      approved: Boolean(post.approvedAt) && (kind === "scheduled" || kind === "handed"),
      youtubeHeld: kind === "scheduled" && youtubeIds.includes(post.id) && !youtubeApproved.has(post.id),
      sent: post.status === "PARTIAL" || Boolean(post.postformePostId),
      destinations,
      time: post.status === "DRAFT" && !post.scheduledAt ? "no date" : relative(when),
      day: kind === "draft" ? "Needs a date" : day === today ? "Today" : formatInZone(when, workspace.timezone, { hour: undefined, minute: undefined, month: "short", day: "numeric" }),
      kind,
      media: post.media.map((item) => ({
        id: item.mediaAsset.id,
        url: item.mediaAsset.publicUrl ?? `/api/media/file/${item.mediaAssetId}`,
        kind: item.mediaAsset.kind,
        contentType: item.mediaAsset.contentType,
      })),
    };
  });

  // sortQueue already put Upcoming first (soonest first), then undated drafts, then Failed / Past.
  const hasUpcoming = cards.some((card) => card.section === "upcoming");
  const otherCount = !hasUpcoming && !all ? await upcomingOnOtherBrands(memberships.map((member) => member.workspaceId), scopeIds) : 0;

  return (
    <ActivityFeed
      cards={cards}
      canEdit={scope.some((member) => hasRole(member.role, "EDITOR"))}
      accounts={await bulkAccountsFor(scope.filter((member) => hasRole(member.role, "EDITOR")).map((member) => member.workspaceId))}
      network={params.network}
      brandName={current.workspace.name}
      otherBrandUpcoming={otherCount}
      empty={<ScopedEmptyState icon={Inbox} brandName={current.workspace.name} all={all} otherCount={otherCount} description="New posts show up here before they go out." />}
    />
  );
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

/** Request-time clock (kept out of the component body for the react purity lint). */
function nowMs() {
  return Date.now();
}
