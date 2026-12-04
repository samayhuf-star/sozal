"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { deletePost, markReminderPosted, retryPost } from "@/actions/posts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { runAction } from "@/lib/action-toast";

/** Retry / Delete buttons on the post page, with toast feedback. */
export function PostActions({ postId, canRetry, canDelete }: { postId: string; canRetry: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      {canRetry ? (
        <Button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              await runAction(retryPost(postId), { loading: "Retrying…", success: "Sent again. Check back in a minute for the result.", error: "Retry failed" });
              router.refresh();
            })
          }
        >
          Retry
        </Button>
      ) : null}
      {canDelete ? (
        confirming ? (
          <span className="inline-flex items-center gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await runAction(deletePost(postId), { loading: "Deleting…", success: "Post deleted", error: "Couldn't delete" });
                  if (result?.ok) router.push("/dashboard");
                  else setConfirming(false);
                })
              }
            >
              Delete for good
            </Button>
          </span>
        ) : (
          <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )
      ) : null}
    </>
  );
}

/** Quora reminders: mark a hand-made post as posted (optionally with its link). */
export function ReminderPostedForm({ targetId }: { targetId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  return (
    <form
      className="flex flex-wrap items-center gap-2 pt-1"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await runAction(markReminderPosted(targetId, url), { loading: "Saving…", success: "Marked as posted", error: "Couldn't mark it posted" });
          if (result?.ok) router.refresh();
        });
      }}
    >
      <Input value={url} onChange={(event) => setUrl(event.target.value)} type="url" inputMode="url" placeholder="Link to your Quora post (optional)" className="h-9 max-w-sm flex-1" />
      <Button type="submit" size="sm" disabled={pending}>
        Mark posted
      </Button>
    </form>
  );
}
