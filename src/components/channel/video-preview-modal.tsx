/* eslint-disable @next/next/no-img-element */
"use client";

import { ExternalLink, Lock, Play, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { fmt, fmtDate } from "@/components/channel/types";
import { formatDuration, formTag } from "@/lib/youtube/video-form";
import type { ChannelVideo } from "@/lib/youtube/channel-core";
import { canEmbedVideo, previewAspect, youtubeEmbedUrl } from "@/lib/youtube/channel-preview";

const VIS_BADGE: Record<string, string> = {
  public: "border-emerald-200 bg-emerald-50 text-emerald-700",
  unlisted: "border-amber-200 bg-amber-50 text-amber-700",
  private: "border-border bg-secondary text-ink-secondary",
  unknown: "border-border bg-secondary text-muted-foreground",
};

/** Thumbnail with a play overlay; clicking it opens the in-page preview. */
export function PreviewThumb({ video, onPreview, className }: { video: ChannelVideo; onPreview: (video: ChannelVideo) => void; className: string }) {
  return (
    <button
      type="button"
      onClick={() => onPreview(video)}
      aria-label={`Preview ${video.title}`}
      className={`group relative block shrink-0 cursor-pointer overflow-hidden bg-secondary ${className}`}
    >
      <img src={video.thumbnail} alt="" loading="lazy" className="size-full object-cover" />
      <span className="absolute inset-0 grid place-items-center bg-black/10 transition-colors group-hover:bg-black/35">
        <span className="grid size-8 place-items-center rounded-full bg-black/70 text-white shadow transition-transform group-hover:scale-110">
          <Play className="size-4 translate-x-px fill-current" aria-hidden />
        </span>
      </span>
    </button>
  );
}

export function PreviewButton({ video, onPreview, className = "" }: { video: ChannelVideo; onPreview: (video: ChannelVideo) => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => onPreview(video)}
      aria-label={`Preview ${video.title}`}
      className={`inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary hover:bg-primary/20 ${className}`}
    >
      <Play className="size-3 fill-current" aria-hidden /> Preview
    </button>
  );
}

/**
 * In-page YouTube preview. The iframe is only mounted while this component is mounted,
 * so closing the modal (unmount) stops playback immediately.
 */
export function VideoPreviewModal({ video, onClose }: { video: ChannelVideo; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [loaded, setLoaded] = useState(false);
  const aspect = previewAspect(video);
  const vertical = aspect === "9:16";
  const embedUrl = canEmbedVideo(video) ? youtubeEmbedUrl(video.id) : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/70 p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Preview: ${video.title}`}
        className={`my-auto w-full overflow-hidden rounded-2xl border border-border bg-card shadow-xl ${vertical ? "max-w-3xl" : "max-w-4xl"}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="min-w-0 truncate text-sm font-semibold text-foreground">{video.title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close preview" className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-secondary hover:bg-secondary">
            <X className="size-4" />
          </button>
        </div>
        <div className={`grid gap-4 p-4 ${vertical ? "sm:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]" : "md:grid-cols-[minmax(0,1fr)_16rem]"}`}>
          <div className={vertical ? "flex justify-center" : ""}>
            <div
              className={`relative overflow-hidden rounded-xl bg-black ${vertical ? "aspect-[9/16] w-full max-w-[min(20rem,calc(80vh*9/16))]" : "aspect-video w-full"}`}
              data-aspect={aspect}
            >
              {embedUrl ? (
                <>
                  {!loaded ? <img src={video.thumbnail} alt="" className="absolute inset-0 size-full object-cover opacity-60" /> : null}
                  <iframe
                    src={embedUrl}
                    title={video.title}
                    className="absolute inset-0 size-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                    onLoad={() => setLoaded(true)}
                  />
                </>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-white">
                  <img src={video.thumbnail} alt="" className="absolute inset-0 size-full object-cover opacity-30" />
                  <Lock className="relative size-7" aria-hidden />
                  <p className="relative text-sm font-medium">
                    {video.visibility === "private"
                      ? "Private videos cannot be embedded by YouTube — open in YouTube Studio to watch."
                      : "This video cannot be previewed here — open it on YouTube to watch."}
                  </p>
                </div>
              )}
            </div>
          </div>
          <div className="space-y-3">
            <p className="text-sm font-semibold text-foreground">{video.title}</p>
            <div className="flex flex-wrap gap-1">
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${VIS_BADGE[video.visibility]}`}>{video.visibility === "unknown" ? "Unchecked" : video.visibility}</span>
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${video.isShort ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-secondary text-ink-secondary"}`}>{formTag(video) ?? "Video"}{formatDuration(video.durationSec) ? " · " + formatDuration(video.durationSec) : ""}</span>
              <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-ink-secondary">{aspect}</span>
            </div>
            <dl className="grid grid-cols-3 gap-2 text-center">
              {[
                ["Views", video.views],
                ["Likes", video.likes],
                ["Comments", video.comments],
              ].map(([label, value]) => (
                <div key={label as string} className="rounded-lg border border-border bg-secondary/40 px-2 py-1.5">
                  <dt className="text-[11px] text-muted-foreground">{label}</dt>
                  <dd className="text-sm font-semibold tabular-nums text-foreground">{fmt(value as number)}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">Published {fmtDate(video.postedAt)}</p>
            {video.visibility === "private" ? (
              <p className="rounded-lg border border-border bg-secondary/40 p-2 text-xs text-ink-secondary">Private videos cannot be embedded by YouTube — open in YouTube Studio to watch.</p>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-1">
              <a href={video.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary">
                Watch on YouTube <ExternalLink className="size-3" aria-hidden />
              </a>
              {video.studioUrl ? (
                <a href={video.studioUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary">
                  Studio <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
