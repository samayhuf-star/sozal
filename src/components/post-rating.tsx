"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";

import { setPostRating } from "@/actions/post-rating";
import { errorMessage } from "@/lib/action-toast";

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/**
 * Score a post 1-10 (10 = love it). One radio group: arrow keys move and pick, Tab leaves it.
 * Selecting the current score again clears it. Updates at once and rolls back with a toast if saving fails.
 */
export function PostRating({ postId, initial, title }: { postId: string; initial: number | null; title: string }) {
  const [value, setValue] = useState<number | null>(initial);
  const [busy, setBusy] = useState(false);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  async function save(next: number | null) {
    const before = value;
    setValue(next);
    setBusy(true);
    try {
      const result = (await setPostRating(postId, next)) as { ok: boolean; error?: unknown };
      if (!result.ok) {
        setValue(before);
        toast.error(errorMessage(result.error as string | undefined, "Couldn't save your score."));
      } else {
        toast.success(next == null ? "Score removed." : `Scored ${next}/10. Autopilot will learn from it.`);
      }
    } catch {
      setValue(before);
      toast.error("Couldn't save your score. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function onKey(event: React.KeyboardEvent, score: number) {
    const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = Math.min(10, Math.max(1, score + step));
    refs.current[next - 1]?.focus();
    if (next !== value) void save(next);
  }

  return (
    <div className="mt-2">
      <p id={`rating-label-${postId}`} className="mb-1 text-xs text-muted-foreground">
        Your score{value ? `: ${value}/10` : " (1 = dislike, 10 = love)"}
      </p>
      <div role="radiogroup" aria-labelledby={`rating-label-${postId}`} className="grid grid-cols-5 gap-1 sm:flex sm:flex-wrap">
        {SCORES.map((score) => {
          const checked = value === score;
          return (
            <button
              key={score}
              ref={(node) => {
                refs.current[score - 1] = node;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`Score ${score} out of 10: ${title}`}
              tabIndex={checked || (value == null && score === 1) ? 0 : -1}
              disabled={busy}
              onClick={() => void save(checked ? null : score)}
              onKeyDown={(event) => onKey(event, score)}
              className={`h-10 min-w-10 rounded-lg border text-sm font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60 sm:h-8 sm:min-w-8 ${checked ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-ink-secondary hover:border-border-strong hover:bg-muted hover:text-foreground"}`}
            >
              {score}
            </button>
          );
        })}
      </div>
    </div>
  );
}
