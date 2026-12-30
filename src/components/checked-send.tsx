"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { sendCheckedAccounts } from "@/actions/failed-posts";
import { Button } from "@/components/ui/button";
import { runAction } from "@/lib/action-toast";

/**
 * For accounts Sozal will not send to again because the post may already be there. The person ticks the ones they checked,
 * then confirms by name. Nothing is ticked for them.
 */
export function CheckedSend({ postId, attemptAt, accounts, onDone }: { postId: string; attemptAt: string; accounts: { id: string; label: string }[]; onDone?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  // Only what is on the page now: an account that is no longer held drops out.
  const chosen = accounts.filter((account) => picked.includes(account.id));

  return (
    <div className="mt-2 space-y-2 rounded-lg border border-border p-3 text-[13px]">
      {confirming && chosen.length > 0 ? (
        <>
          <p className="font-medium">Send this post now to:</p>
          <ul className="list-disc pl-5">
            {chosen.map((account) => (
              <li key={account.id} className="break-words">{account.label}</li>
            ))}
          </ul>
          <p className="text-muted-foreground">You are confirming that the post is not on {chosen.length === 1 ? "this account" : "any of these accounts"}. If it is, it will appear twice.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await runAction(sendCheckedAccounts(postId, { targetIds: chosen.map((account) => account.id), attemptAt }), {
                    loading: "Sending…",
                    success: "Sent. Check back in a minute for the result.",
                    error: "Not sent",
                  });
                  setPicked([]);
                  setConfirming(false);
                  onDone?.();
                  router.refresh();
                })
              }
            >
              Yes, send to {chosen.length === 1 ? "this account" : `these ${chosen.length} accounts`}
            </Button>
          </div>
        </>
      ) : (
        <fieldset className="space-y-2" disabled={pending}>
          <legend className="font-medium">Which accounts did you check?</legend>
          {accounts.map((account) => (
            <label key={account.id} className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={picked.includes(account.id)}
                onChange={(event) => setPicked(event.target.checked ? [...picked, account.id] : picked.filter((id) => id !== account.id))}
              />
              <span className="min-w-0 break-words">{account.label}</span>
            </label>
          ))}
          <Button type="button" size="sm" variant="outline" disabled={chosen.length === 0} onClick={() => setConfirming(true)}>
            I checked, it is not there. Send it
          </Button>
        </fieldset>
      )}
    </div>
  );
}
