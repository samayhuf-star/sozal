"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  deleteFailedPost,
  dismissAllFailedPosts,
  dismissFailedPost,
  getFailedPosts,
  moveFailedPostToDraft,
  rescheduleFailedPost,
  restoreFailedPost,
  retryAllFailedPosts,
  retryFailedPost,
} from "@/actions/failed-posts";
import type { FailedPostView } from "@/lib/failed-posts";
import { CheckedSend } from "@/components/checked-send";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const OPEN_FAILED_REVIEW_EVENT = "sozal:open-failed-review";

const btn = "inline-flex h-7 items-center rounded-md border border-border bg-card px-2.5 text-[12px] font-medium text-foreground hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50";
const btnPrimary = "inline-flex h-7 items-center rounded-md bg-primary px-2.5 text-[12px] font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const btnDanger = "inline-flex h-7 items-center rounded-md border border-danger-border bg-card px-2.5 text-[12px] font-medium text-destructive hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-50";

function when(iso: string | null, tz: string) {
  if (!iso) return "No schedule";
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) + " " + tz;
  } catch {
    return new Date(iso).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  }
}

function errText(error: unknown) {
  if (!error) return "Something went wrong.";
  if (typeof error === "string") return error;
  if (typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return "Something went wrong.";
}

export function FailedPostsReview() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const [posts, setPosts] = useState<FailedPostView[]>([]);
  const [dismissedCount, setDismissedCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [rescheduleFor, setRescheduleFor] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [pending, start] = useTransition();

  const load = useCallback(async (includeDismissed: boolean) => {
    try {
      const result = await getFailedPosts({ includeDismissed });
      setPosts(result.posts);
      setDismissedCount(result.dismissedCount);
    } catch {
      toast.error("Couldn't load failed posts.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Event-handler wrapper: shows the loading hint before fetching.
  const reload = useCallback(
    async (includeDismissed: boolean) => {
      setLoading(true);
      await load(includeDismissed);
    },
    [load],
  );

  useEffect(() => {
    const onOpen = () => {
      setOpen(true);
      setRescheduleFor(null);
      setLoading(true);
      void load(showDismissed);
    };
    window.addEventListener(OPEN_FAILED_REVIEW_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_FAILED_REVIEW_EVENT, onOpen);
  }, [load, showDismissed]);

  function run(fn: () => Promise<{ ok: boolean; error?: unknown }>, success: string) {
    start(async () => {
      const result = await fn().catch((error) => ({ ok: false, error }));
      if (result.ok) toast.success(success);
      else toast.error(errText(result.error));
      await reload(showDismissed);
      router.refresh();
    });
  }

  const active = posts.filter((post) => !post.failureDismissedAt);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Failed posts (last 7 days)</DialogTitle>
          <DialogDescription>
            Retry, reschedule, edit or delete each failed post, or dismiss it so it leaves the banner. Dismissing keeps the post itself.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btnPrimary}
            disabled={pending || active.length === 0}
            onClick={() => {
              if (window.confirm(`Send ${active.length} failed post${active.length === 1 ? "" : "s"} again now? Only accounts that failed are sent again. YouTube videos waiting for approval are approved too.`)) {
                start(async () => {
                  const result = await retryAllFailedPosts().catch((error) => ({ ok: false, retried: 0, failed: [], error }));
                  if (result.retried) toast.success(`Retried ${result.retried} post${result.retried === 1 ? "" : "s"}.`);
                  if (result.failed?.length) toast.error(`${result.failed.length} couldn't be retried: ${result.failed[0].error}`);
                  else if (!result.ok && !result.retried) toast.error(errText(result.error));
                  await reload(showDismissed);
                  router.refresh();
                });
              }
            }}
          >
            Retry all failed
          </button>
          <button
            type="button"
            className={btn}
            disabled={pending || active.length === 0}
            onClick={() => run(() => dismissAllFailedPosts(), "Dismissed all failed posts")}
          >
            Dismiss all
          </button>
          <label className="ml-auto flex items-center gap-1.5 text-[12px] text-muted-foreground">
            <input type="checkbox" checked={showDismissed} onChange={(event) => { setShowDismissed(event.target.checked); void reload(event.target.checked); }} />
            Show dismissed{dismissedCount ? ` (${dismissedCount})` : ""}
          </label>
        </div>

        {loading && posts.length === 0 ? <p className="text-[13px] text-muted-foreground">Loading…</p> : null}
        {!loading && posts.length === 0 ? <p className="text-[13px] text-muted-foreground">No failed posts to review.</p> : null}

        <ul className="space-y-3">
          {posts.map((post) => {
            const dismissed = Boolean(post.failureDismissedAt);
            const failedTargets = post.targets.filter((target) => target.status === "FAILED");
            const held = failedTargets.some((target) => target.error?.startsWith("Waiting for Samay's approval"));
            return (
              <li key={post.id} className={`rounded-lg border border-border p-3 ${dismissed ? "opacity-70" : ""}`}>
                <div className="flex flex-wrap items-center gap-2 text-[12px]">
                  <span className="rounded-full bg-muted px-2 py-0.5 font-medium">{post.brand}</span>
                  <span className={`rounded-full px-2 py-0.5 font-medium ${post.partial ? "bg-warning-soft text-warning-ink" : "bg-danger-soft text-danger-ink"}`}>
                    {post.partial ? "Partly published" : "Failed"}
                  </span>
                  {dismissed ? <span className="rounded-full border border-border px-2 py-0.5">Dismissed</span> : null}
                  <span className="text-muted-foreground">
                    Scheduled {when(post.scheduledAt, post.timezone)} · updated {when(post.updatedAt, post.timezone)}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px] leading-5">
                  <Link href={`/dashboard/posts/${post.id}`} className="hover:underline">
                    {post.caption || "Untitled post"}
                  </Link>
                </p>
                <ul className="mt-2 space-y-1">
                  {(failedTargets.length ? failedTargets : post.targets).map((target) => (
                    <li key={target.id} className="text-[12px] leading-5">
                      <span className="font-medium">{target.platformLabel}</span> <span className="text-muted-foreground">{target.account}</span>
                      {" · "}
                      <span className={target.status === "FAILED" ? "text-destructive" : "text-muted-foreground"}>{target.status.toLowerCase()}</span>
                      {target.health === "DISCONNECTED" ? <span className="text-destructive"> · account disconnected</span> : null}
                      {target.error ? <span className="block pl-2 text-muted-foreground">{target.error}</span> : null}
                    </li>
                  ))}
                </ul>
                {post.targets.some((t) => t.status === "PUBLISHED") ? (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Already live on: {post.targets.filter((t) => t.status === "PUBLISHED").map((t) => `${t.platformLabel} ${t.account}`).join(", ")}
                  </p>
                ) : null}
                {post.retryBlocked ? <p className="mt-1 text-[12px] text-destructive">{post.retryBlocked}</p> : null}

                {post.canEdit ? (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {dismissed ? (
                      <button type="button" className={btn} disabled={pending} onClick={() => run(() => restoreFailedPost(post.id), "Restored")}>
                        Undo dismiss
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={pending || Boolean(post.retryBlocked)}
                      title={post.retryBlocked ?? "Send the failed accounts again now"}
                      onClick={() => {
                        if (window.confirm(held ? "Approve this video for YouTube and send it now?" : "Retry this post now? Only accounts that failed are sent again.")) run(() => retryFailedPost(post.id), "Sent again. Check back in a minute.");
                      }}
                    >
                      {held ? "Approve and send" : "Retry now"}
                    </button>
                    <button type="button" className={btn} disabled={pending} onClick={() => setRescheduleFor(rescheduleFor === post.id ? null : post.id)}>
                      Reschedule
                    </button>
                    {post.partial ? (
                      <Link href={`/dashboard/posts/${post.id}`} className={btn} title="Partly live posts can't be edited; retry or reschedule the failed accounts.">
                        View post
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className={btn}
                        disabled={pending}
                        onClick={() =>
                          start(async () => {
                            const result = await moveFailedPostToDraft(post.id).catch((error) => ({ ok: false as const, error }));
                            if (result.ok && "editUrl" in result) {
                              toast.success("Moved to drafts");
                              setOpen(false);
                              router.push(result.editUrl);
                            } else toast.error(errText(result.error));
                          })
                        }
                      >
                        Move to draft / Edit
                      </button>
                    )}
                    <button
                      type="button"
                      className={btnDanger}
                      disabled={pending || post.deleteMode === "blocked"}
                      onClick={() => {
                        const note =
                          post.deleteMode === "dismiss"
                            ? "Part of this post is already live, so it stays in Post history. Remove it from the Queue and dismiss this failure?"
                            : "Delete this failed post permanently?";
                        if (window.confirm(note)) run(() => deleteFailedPost(post.id), post.deleteMode === "dismiss" ? "Removed and dismissed" : "Post deleted");
                      }}
                    >
                      Delete
                    </button>
                    {!dismissed ? (
                      <button type="button" className={btn} disabled={pending} onClick={() => run(() => dismissFailedPost(post.id), "Dismissed")}>
                        Dismiss
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-2 text-[12px] text-muted-foreground">View-only access to this brand.</p>
                )}

                {post.canEdit && post.attemptAt && post.targets.some((target) => target.canConfirm) ? (
                  <CheckedSend
                    postId={post.id}
                    attemptAt={post.attemptAt}
                    accounts={post.targets.filter((target) => target.canConfirm).map((target) => ({ id: target.id, label: `${target.platformLabel} ${target.account}` }))}
                    onDone={() => void reload(showDismissed)}
                  />
                ) : null}

                {rescheduleFor === post.id ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-md bg-muted/50 p-2">
                    <button type="button" className={btn} disabled={pending} onClick={() => run(() => rescheduleFailedPost(post.id, { preset: "1h" }), "Rescheduled for 1 hour from now")}>
                      In 1 hour
                    </button>
                    <button type="button" className={btn} disabled={pending} onClick={() => run(() => rescheduleFailedPost(post.id, { preset: "tomorrow" }), "Rescheduled for tomorrow")}>
                      Tomorrow (same time)
                    </button>
                    <input
                      type="datetime-local"
                      value={custom}
                      onChange={(event) => setCustom(event.target.value)}
                      className="h-7 rounded-md border border-border bg-card px-2 text-[12px]"
                      aria-label={`Custom date and time (${post.timezone})`}
                    />
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={pending || !custom}
                      onClick={() => run(() => rescheduleFailedPost(post.id, { local: custom }), "Rescheduled")}
                    >
                      Set
                    </button>
                    <span className="text-[11px] text-muted-foreground">Custom time is in {post.timezone}</span>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
