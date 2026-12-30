import Link from "next/link";

import { CheckedSend } from "@/components/checked-send";
import { MascotCue } from "@/components/mascot-cue";
import { PostRating } from "@/components/post-rating";
import { PostChangeButton } from "@/components/post-change-button";
import { PlatformBadge, PlatformBadges } from "@/components/platform-badge";
import { PostActions, ReminderPostedForm } from "@/components/post-actions";
import { StatusPill } from "@/components/status-pill";
import { PostVideoPlayer } from "@/components/post-video-player";
import { Button } from "@/components/ui/button";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isReminderPlatform, platformById } from "@/lib/platforms";
import { canConfirmTarget } from "@/lib/publish-guard";
import { formatInZone } from "@/lib/time";
import { notFound } from "next/navigation";

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { current, memberships } = await resolveWorkspace(user.id);
  if (!current) return null;
  const { id } = await params;
  const post = await prisma.post.findFirst({
    where: { id, workspaceId: { in: memberships.map((member) => member.workspaceId) } },
    include: {
      targets: { include: { socialAccount: true } },
      media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
    },
  });
  if (!post) notFound();
  const editable = post.status === "DRAFT" || post.status === "SCHEDULED" || post.status === "FAILED";
  const canEdit = hasRole(memberships.find((member) => member.workspaceId === post.workspaceId)?.role ?? "VIEWER", "EDITOR");
  const toConfirm = canEdit && (post.status === "FAILED" || post.status === "PARTIAL") ? post.targets.filter((target) => canConfirmTarget(post, target)) : [];

  return (
    <div className="space-y-6">
      {post.status === "PUBLISHED" ? <MascotCue mood="happy" /> : null}
      {post.status === "FAILED" || post.status === "PARTIAL" ? <MascotCue mood="sad" /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={post.status} />
            <PlatformBadges targets={post.targets.map((target) => ({ platform: target.socialAccount.platform, status: target.status, account: `@${target.socialAccount.username}` }))} />
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-[-0.02em]">{post.title || post.caption.slice(0, 80) || "Untitled"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {post.scheduledAt ? formatInZone(post.scheduledAt, post.timezone) : "No schedule"} · {post.timezone}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && canEdit ? (
            <Button asChild variant="outline">
              <Link href={`/dashboard/compose/${post.id}`}>Edit</Link>
            </Button>
          ) : null}
          {canEdit && (post.status === "DRAFT" || post.status === "SCHEDULED") ? <PostChangeButton postId={post.id} title={post.title || post.caption.slice(0, 60) || "Untitled"} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-foreground" /> : null}
          {canEdit ? (
            <PostActions
              postId={post.id}
              canRetry={post.status === "FAILED" || post.status === "PARTIAL"}
              canDelete={!post.postformePostId && (post.status === "DRAFT" || post.status === "SCHEDULED" || post.status === "FAILED")}
            />
          ) : null}
        </div>
      </div>
      {post.failureReason ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm break-words text-danger-ink">{post.failureReason}</p> : null}
      {post.sendAttemptedAt && toConfirm.length > 0 ? (
        <CheckedSend
          postId={post.id}
          attemptAt={post.sendAttemptedAt.toISOString()}
          accounts={toConfirm.map(({ id, socialAccount }) => ({ id, label: `${platformById(socialAccount.platform)?.label ?? socialAccount.platform} ${socialAccount.displayName || `@${socialAccount.username.replace(/^@/, "")}`}` }))}
        />
      ) : null}
      <PostRating postId={post.id} initial={post.ownerRating} title={post.title || post.caption.slice(0, 60) || "Untitled"} />
      <p className="whitespace-pre-wrap text-sm">{post.caption}</p>
      <div className="flex flex-wrap gap-3">
        {post.media.map((item) =>
          item.mediaAsset.kind === "IMAGE" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={item.id} src={item.mediaAsset.publicUrl ?? `/api/media/file/${item.mediaAssetId}`} alt="" className="h-32 w-32 rounded-lg object-cover" />
          ) : (
            <PostVideoPlayer key={item.id} src={item.mediaAsset.publicUrl ?? `/api/media/file/${item.mediaAssetId}`} contentType={item.mediaAsset.contentType} />
          ),
        )}
      </div>
      <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
        {post.targets.map((target) => (
          <li key={target.id} className="space-y-1 px-4 py-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2"><PlatformBadge platform={target.socialAccount.platform} status={target.status} /> @{target.socialAccount.username}</span>
              <StatusPill status={target.status} />
            </div>
            {target.captionOverride ? <p className="text-muted-foreground">On this account: {target.captionOverride}</p> : null}
            {target.failureReason ? <p className="mt-1 rounded-md border border-danger-border bg-danger-soft px-2 py-1 break-words text-danger-ink">{target.failureReason}</p> : null}
            {isReminderPlatform(target.socialAccount.platform) ? (
              <p className="text-muted-foreground">
                {target.linkUrl ? (
                  <>
                    Answer to{" "}
                    <a href={target.linkUrl} target="_blank" rel="noreferrer" className="underline">
                      this question
                    </a>
                  </>
                ) : (
                  "A post on the profile or a Space"
                )}
                {target.status === "REMINDED" ? " · emailed to you to post" : null}
                {target.status === "PUBLISHED" && target.platformUrl && target.platformUrl !== target.linkUrl ? (
                  <>
                    {" · "}
                    <a href={target.platformUrl} target="_blank" rel="noreferrer" className="underline">
                      Open on Quora
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
            {isReminderPlatform(target.socialAccount.platform) && (target.status === "REMINDED" || target.status === "FAILED") && canEdit ? (
              <ReminderPostedForm targetId={target.id} />
            ) : null}
            {target.status === "PUBLISHED" && !isReminderPlatform(target.socialAccount.platform) ? (
              <p className="text-muted-foreground">
                {target.views ?? "–"} views · {target.likes ?? "–"} likes · {target.comments ?? "–"} comments · {target.shares ?? "–"} shares
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
