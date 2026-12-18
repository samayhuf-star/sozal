"use client";

import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { useState, useTransition } from "react";

import { applyCaptionVariant, getChangeOptions, regenerateCaption, requestCreative, swapPostMediaFromLibrary, undoLastChange } from "@/actions/post-change";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { runAction } from "@/lib/action-toast";

type Options = {
  caption: string;
  variants: { text: string; label: string }[];
  currentMediaIds: string[];
  library: { id: string; kind: "IMAGE" | "VIDEO"; filename: string; url: string; contentType: string }[];
  format: "GIF" | "REEL" | "OTHER";
  switches: { to: "GIF" | "REEL"; allowed: boolean; reason?: string }[];
  canUndo: boolean;
};

const btn = "inline-flex h-8 items-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-border-strong hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50";

/**
 * "Change" icon on a post card or row. Opens a dialog to switch caption version, write a new caption with AI,
 * swap the media from the brand library, re-render the creative or switch GIF <-> Reel, and undo the last change.
 * Only shown for drafts and scheduled posts.
 */
export function PostChangeButton({ postId, title, className }: { postId: string; title: string; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function load() {
    const result = (await getChangeOptions(postId)) as { ok: boolean; error?: { message: string } } & Partial<Options>;
    if (!result.ok) {
      setError(result.error?.message ?? "Could not load the options.");
      setOptions(null);
      return;
    }
    setError(null);
    setOptions(result as Options);
  }

  function act(run: () => Promise<unknown>, labels: { loading: string; success: string; error: string }, reload = true) {
    start(async () => {
      const result = await runAction(run as () => Promise<{ ok: boolean; error?: { message: string; hint?: string | null } }>, labels);
      if (result?.ok) {
        router.refresh();
        if (reload) await load();
      }
    });
  }

  return (
    <>
      <button
        type="button"
        aria-label={`Change: ${title}`}
        title="Change caption, media or format"
        className={className ?? `${btn} gap-1.5`}
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        <ArrowLeftRight className="size-3.5" aria-hidden="true" />
        <span>Change</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Change this post</DialogTitle>
            <DialogDescription className="line-clamp-1">{title}. Changes save straight to the post and can be undone.</DialogDescription>
          </DialogHeader>
          {error ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p> : null}
          {!options && !error ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
          {options ? (
            <div className="space-y-5 text-sm">
              <section className="space-y-2" aria-label="Caption">
                <h3 className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Caption</h3>
                {options.variants.length > 1 ? (
                  <ul className="space-y-1.5">
                    {options.variants.map((variant) => (
                      <li key={variant.text} className={`flex items-start gap-2 rounded-lg border p-2.5 ${variant.text === options.caption.trim() ? "border-brand-300 bg-brand-50" : "border-border bg-muted"}`}>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs text-muted-foreground">{variant.label}</p>
                          <p className="line-clamp-3 whitespace-pre-wrap">{variant.text}</p>
                        </div>
                        {variant.text === options.caption.trim() ? (
                          <span className="shrink-0 rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-medium text-brand-700">In use</span>
                        ) : (
                          <button type="button" disabled={pending} className={btn} onClick={() => act(() => applyCaptionVariant(postId, variant.text), { loading: "Switching…", success: "Caption switched", error: "Couldn't switch" })}>
                            Use this
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="line-clamp-3 whitespace-pre-wrap text-muted-foreground">{options.caption || "No caption yet."}</p>
                )}
                <button type="button" disabled={pending} className={btn} onClick={() => act(() => regenerateCaption(postId), { loading: "Writing a new caption…", success: "New caption saved", error: "Couldn't write a caption" })}>
                  Write a new caption (AI)
                </button>
              </section>

              <section className="space-y-2" aria-label="Media">
                <h3 className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Media</h3>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={pending} className={btn} onClick={() => act(() => requestCreative(postId, "regenerate"), { loading: "Queuing…", success: "Rendering a new creative. The post updates when it is ready.", error: "Couldn't start the render" }, false)}>
                    Regenerate creative
                  </button>
                  {options.switches.map((item) => (
                    <button
                      key={item.to}
                      type="button"
                      disabled={pending || !item.allowed || options.format === item.to}
                      title={item.allowed ? undefined : item.reason}
                      className={btn}
                      onClick={() => act(() => requestCreative(postId, item.to), { loading: "Queuing…", success: `Rendering the ${item.to === "GIF" ? "GIF" : "Reel"}. The post updates when it is ready.`, error: "Couldn't start the render" }, false)}
                    >
                      {options.format === item.to ? `Already a ${item.to === "GIF" ? "GIF" : "Reel"}` : `Switch to ${item.to === "GIF" ? "GIF" : "Reel"}`}
                    </button>
                  ))}
                </div>
                {options.switches.some((item) => !item.allowed && item.reason) ? <p className="text-xs text-muted-foreground">{options.switches.filter((item) => !item.allowed).map((item) => `${item.to === "GIF" ? "GIF" : "Reel"}: ${item.reason}`).join(" ")}</p> : null}
                <p className="text-xs text-muted-foreground">Or pick from this brand&apos;s library:</p>
                {options.library.length === 0 ? <p className="text-xs text-muted-foreground">No media in the library yet.</p> : null}
                <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {options.library.map((asset) => {
                    const current = options.currentMediaIds.includes(asset.id);
                    return (
                      <li key={asset.id}>
                        <button
                          type="button"
                          disabled={pending || current}
                          aria-label={`${current ? "Current media" : "Use"}: ${asset.filename}`}
                          className={`relative block aspect-square w-full overflow-hidden rounded-lg border border-border bg-secondary transition-[box-shadow,border-color] hover:border-border-strong ${current ? "border-primary ring-2 ring-ring/40" : ""}`}
                          onClick={() => act(() => swapPostMediaFromLibrary(postId, [asset.id]), { loading: "Swapping…", success: "Media swapped", error: "Couldn't swap the media" })}
                        >
                          {asset.kind === "VIDEO" ? (
                            <video src={asset.url} muted playsInline preload="metadata" className="size-full object-cover" />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={asset.url} alt="" className="size-full object-cover" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <div className="flex justify-between gap-2 border-t border-divider pt-4">
                <button type="button" disabled={pending || !options.canUndo} className={btn} onClick={() => act(() => undoLastChange(postId), { loading: "Undoing…", success: "Last change undone", error: "Couldn't undo" })}>
                  Undo last change
                </button>
                <button type="button" className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-hover" onClick={() => setOpen(false)}>Done</button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
