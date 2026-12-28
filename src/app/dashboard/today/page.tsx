import { CalendarCheck, Play } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { InlineError } from "@/components/inline-error";
import { PlatformBadge } from "@/components/platform-badge";
import { SyncButton } from "@/components/sync-button";
import { VideoPreviewButton } from "@/components/video-preview";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { postsInWindow, recapOutcome, recapTime, recapWindows, type DayWindow } from "@/lib/day-recap";
import { prisma } from "@/lib/db";
import { load } from "@/lib/load";
import { badgeFullLabel } from "@/lib/platform-badge";
import { formatInZone } from "@/lib/time";
import { previewSource } from "@/lib/youtube/preview-source";

export const metadata: Metadata = { title: "Dashboard" };

export const dynamic = "force-dynamic";

function fetchPosts(workspaceIds: string[], from: Date, to: Date) {
  const range = { gte: from, lt: to };
  return prisma.post.findMany({
    where: {
      workspaceId: { in: workspaceIds },
      status: { in: ["PUBLISHED", "PARTIAL", "FAILED", "PUBLISHING"] },
      OR: [{ publishedAt: range }, { publishedAt: null, scheduledAt: range }],
    },
    include: {
      targets: { include: { socialAccount: { select: { platform: true, username: true } } } },
      media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
    },
  });
}

type RecapRow = Awaited<ReturnType<typeof fetchPosts>>[number];

export default async function TodayPage() {
  const user = await requireUser();
  const { current, all, scope } = await resolveWorkspace(user.id);
  if (!current) return null;
  const zone = current.workspace.timezone;
  const now = new Date();
  const { today, yesterday } = recapWindows(now, zone);
  const ids = scope.map((member) => member.workspaceId);
  const brands = new Map(scope.map((member) => [member.workspaceId, member.workspace.name]));

  const loaded = await load("dashboard", () =>
    Promise.all([
      fetchPosts(ids, yesterday.start, today.end),
      prisma.post.count({ where: { workspaceId: { in: ids }, dismissedAt: null, status: { in: ["SCHEDULED", "PUBLISHING"] }, publishedAt: null, scheduledAt: { gt: now, lt: today.end } } }),
    ]),
  );
  if (!loaded.ok) {
    return <InlineError title="Couldn't load the dashboard" message={loaded.message} hint={loaded.hint ?? "Try again in a moment."} reference={loaded.reference} retryHref="/dashboard/today" />;
  }
  const [posts, still] = loaded.data;

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            {all ? "All brands" : current.workspace.name} · times in {zone.replaceAll("_", " ")}
          </p>
        </div>
        <SyncButton />
      </div>
      <Day
        heading="Went out today"
        window={today}
        posts={postsInWindow(posts, today)}
        now={now}
        zone={zone}
        brands={brands}
        note={still ? <Link href="/dashboard" className="font-medium text-primary hover:underline">{still} more scheduled today</Link> : null}
        empty={still ? "Nothing has gone out yet today." : "Nothing has gone out today, and nothing else is scheduled for today."}
      />
      <Day heading="Went out yesterday" window={yesterday} posts={postsInWindow(posts, yesterday)} now={now} zone={zone} brands={brands} empty="Nothing went out yesterday." />
    </div>
  );
}

function Day({ heading, window, posts, now, zone, brands, note, empty }: { heading: string; window: DayWindow; posts: RecapRow[]; now: Date; zone: string; brands: Map<string, string>; note?: React.ReactNode; empty: string }) {
  const sent = posts.filter((post) => recapOutcome(post, now) === "sent");
  const sending = posts.filter((post) => recapOutcome(post, now) === "sending");
  const failed = posts.filter((post) => recapOutcome(post, now) === "failed");
  const placed = sent.reduce((sum, post) => sum + post.targets.filter((target) => target.status === "PUBLISHED").length, 0);
  const id = `day-${window.key}`;

  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="text-lg font-semibold tracking-[-0.01em]">
          {heading} <span className="font-normal text-muted-foreground">{formatInZone(window.start, zone, { weekday: "short", hour: undefined, minute: undefined })}</span>
        </h2>
        <p className="text-sm text-muted-foreground">
          {sent.length} post{sent.length === 1 ? "" : "s"} on {placed} account{placed === 1 ? "" : "s"}
          {sending.length ? ` · ${sending.length} sending now` : ""}
          {note ? <> · {note}</> : null}
        </p>
      </div>

      {sent.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {sent.map((post) => <SentCard key={post.id} post={post} zone={zone} brand={brands.get(post.workspaceId) ?? "Brand"} />)}
        </ul>
      ) : (
        <EmptyState compact icon={CalendarCheck} title={empty} />
      )}

      {failed.length ? (
        <details className="rounded-xl border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger-ink">
          <summary className="cursor-pointer font-medium">{failed.length} post{failed.length === 1 ? "" : "s"} did not go out anywhere</summary>
          <ul className="mt-2 space-y-2">
            {failed.map((post) => (
              <li key={post.id}>
                <Link href={`/dashboard/posts/${post.id}`} className="font-medium underline">{titleOf(post)}</Link>
                <span className="block text-xs break-words">{brands.get(post.workspaceId)} · {post.failureReason || "No reason recorded"}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function titleOf(post: RecapRow) {
  return (post.title || post.caption || "Untitled").replace(/\s+/g, " ").trim().slice(0, 110);
}

function SentCard({ post, zone, brand }: { post: RecapRow; zone: string; brand: string }) {
  const title = titleOf(post);
  const at = recapTime(post);
  const time = at ? formatInZone(at, zone, { month: undefined, day: undefined }) : "";
  const missed = post.targets.filter((target) => target.status === "FAILED");
  const views = post.targets.reduce((sum, target) => sum + (target.views ?? 0), 0);
  const likes = post.targets.reduce((sum, target) => sum + (target.likes ?? 0), 0);

  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <Thumb post={post} title={title} brand={brand} when={at ? formatInZone(at, zone) : null} views={views} likes={likes} />
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <p className="truncate text-xs text-muted-foreground">{time} · {brand}</p>
        <Link href={`/dashboard/posts/${post.id}`} className="line-clamp-2 text-sm font-medium break-words hover:underline">{title}</Link>
        <div className="flex flex-wrap gap-1">
          {post.targets.map((target) => {
            const badge = <PlatformBadge platform={target.socialAccount.platform} status={target.status} account={`@${target.socialAccount.username}`} />;
            return target.platformUrl ? (
              <a key={target.id} href={target.platformUrl} target="_blank" rel="noreferrer" aria-label={`Open on ${badgeFullLabel(target.socialAccount.platform)}`} className="rounded-full hover:opacity-75">{badge}</a>
            ) : (
              <span key={target.id}>{badge}</span>
            );
          })}
        </div>
        {missed.length ? (
          <details className="mt-auto text-xs text-danger-ink">
            <summary className="cursor-pointer font-medium">Missed {missed.map((target) => badgeFullLabel(target.socialAccount.platform)).join(", ")}</summary>
            <ul className="mt-1 space-y-1">
              {missed.map((target) => (
                <li key={target.id} className="break-words">{badgeFullLabel(target.socialAccount.platform)}: {(target.failureReason || "No reason recorded").slice(0, 200)}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </li>
  );
}

function Thumb({ post, title, brand, when, views, likes }: { post: RecapRow; title: string; brand: string; when: string | null; views: number; likes: number }) {
  const frame = "relative block aspect-[4/5] w-full overflow-hidden bg-secondary";
  const assets = post.media.map((item) => item.mediaAsset);
  const video = assets.find((asset) => asset.kind === "VIDEO" || asset.contentType.startsWith("video/"));
  const image = assets.find((asset) => asset !== video && asset.kind === "IMAGE");
  const imageUrl = image ? (image.publicUrl ?? `/api/media/file/${image.id}`) : null;
  const youtube = post.targets.find((target) => target.socialAccount.platform === "YOUTUBE" && target.platformUrl)?.platformUrl ?? null;
  const embed = previewSource(youtube);
  const playUrl = video ? (video.publicUrl ?? `/api/media/file/${video.id}`) : embed?.kind === "youtube" ? youtube : null;

  if (playUrl) {
    const poster = video ? null : (imageUrl ?? (embed?.kind === "youtube" ? `https://i.ytimg.com/vi/${new URL(embed.openUrl).searchParams.get("v")}/hqdefault.jpg` : null));
    return (
      <VideoPreviewButton
        title={title}
        url={playUrl}
        vertical
        badges={[brand]}
        facts={[{ label: "Views", value: views.toLocaleString() }, { label: "Likes", value: likes.toLocaleString() }]}
        when={when ? `Went out ${when}` : null}
        className={`group cursor-pointer ${frame}`}
      >
        {video ? (
          // Two seconds in: the hook is on screen by then, while the first frame is often blank.
          <video src={`${playUrl}#t=2`} muted playsInline preload="metadata" className="size-full object-cover" />
        ) : poster ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={poster} alt="" loading="lazy" className="size-full object-cover" />
        ) : null}
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-11 place-items-center rounded-full bg-black/60 text-white transition-colors group-hover:bg-black/80">
            <Play className="size-5 fill-white" aria-hidden />
          </span>
        </span>
      </VideoPreviewButton>
    );
  }
  if (imageUrl) {
    return (
      <Link href={`/dashboard/posts/${post.id}`} className={frame}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt={title} loading="lazy" className="size-full object-cover" />
      </Link>
    );
  }
  return (
    <Link href={`/dashboard/posts/${post.id}`} className={`${frame} p-4`}>
      <span className="line-clamp-[9] text-sm break-words whitespace-pre-line text-ink-secondary">{post.caption || title}</span>
    </Link>
  );
}
