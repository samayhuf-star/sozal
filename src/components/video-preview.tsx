"use client";

import { ExternalLink, Lock, Play, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { previewSource } from "@/lib/youtube/preview-source";

export interface PreviewFact {
  label: string;
  value: string;
}

export interface VideoPreviewProps {
  title: string;
  /** Media file, YouTube link or Google Drive link. */
  url: string;
  poster?: string | null;
  /** Known shape. For media files the real shape is read from the video. */
  vertical?: boolean;
  badges?: string[];
  facts?: PreviewFact[];
  /** Shown under the facts, e.g. "Goes out 26 Dec, 5:30 PM". */
  when?: string | null;
  children?: React.ReactNode;
}

/** Clicks and pointer events inside the dialog must not reach the row, link or drag handle it was opened from. */
const stop = (event: React.SyntheticEvent) => event.stopPropagation();

/** The player: same layout as the My Channels preview, for videos that are not on YouTube yet as well as those that are. */
export function VideoPreviewDialog({ title, url, poster, vertical: known, badges = [], facts = [], when, children, onClose }: VideoPreviewProps & { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const source = previewSource(url);
  const vertical = ratio !== null ? ratio < 1 : Boolean(known);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    // Capture phase: the dialog stops key events from bubbling to the row it was opened from.
    window.addEventListener("keydown", onKey, true);
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const openUrl = source ? (source.kind === "file" ? source.url : source.openUrl) : null;
  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex justify-center overflow-y-auto bg-black/70 p-3 sm:p-6"
      onClick={stop}
      onPointerDown={stop}
      onKeyDown={stop}
      onMouseDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={"Preview: " + title} className={"my-auto w-full overflow-hidden rounded-2xl border border-border bg-card text-left shadow-xl " + (vertical ? "max-w-3xl" : "max-w-4xl")}>
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="min-w-0 truncate text-sm font-semibold text-foreground">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close preview" className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-secondary hover:bg-secondary">
            <X className="size-4" />
          </button>
        </div>
        <div className={"grid gap-4 p-4 " + (vertical ? "sm:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]" : "md:grid-cols-[minmax(0,1fr)_18rem]")}>
          <div className={vertical ? "flex justify-center" : ""}>
            <div className={"relative overflow-hidden rounded-xl bg-black " + (vertical ? "aspect-[9/16] w-full max-w-[min(20rem,calc(70vh*9/16))]" : "aspect-video w-full")}>
              {!source || failed ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-white">
                  <Lock className="size-7" aria-hidden />
                  <p className="text-sm font-medium">This video could not be played here.</p>
                </div>
              ) : source.kind === "file" ? (
                <video
                  src={source.url}
                  poster={poster ?? undefined}
                  controls
                  autoPlay
                  playsInline
                  preload="metadata"
                  className="absolute inset-0 size-full object-contain"
                  onLoadedMetadata={(event) => {
                    const video = event.currentTarget;
                    if (video.videoWidth && video.videoHeight) setRatio(video.videoWidth / video.videoHeight);
                  }}
                  onError={() => setFailed(true)}
                />
              ) : (
                <iframe src={source.embedUrl} title={title} className="absolute inset-0 size-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
              )}
            </div>
          </div>
          <div className="min-w-0 space-y-3">
            <p className="break-words text-sm font-semibold text-foreground">{title}</p>
            {badges.length ? (
              <div className="flex flex-wrap gap-1">
                {badges.map((badge) => <span key={badge} className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-ink-secondary">{badge}</span>)}
              </div>
            ) : null}
            {facts.length ? (
              <dl className="grid grid-cols-3 gap-2 text-center">
                {facts.map((fact) => (
                  <div key={fact.label} className="rounded-lg border border-border bg-secondary/40 px-2 py-1.5">
                    <dt className="text-[11px] text-muted-foreground">{fact.label}</dt>
                    <dd className="text-sm font-semibold tabular-nums text-foreground">{fact.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {when ? <p className="text-xs text-muted-foreground">{when}</p> : null}
            {children}
            {openUrl ? (
              <a href={openUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary">
                {source?.kind === "youtube" ? "Watch on YouTube" : source?.kind === "drive" ? "Open in Google Drive" : "Open the video file"} <ExternalLink className="size-3" aria-hidden />
              </a>
            ) : null}
            {source?.kind === "drive" ? <p className="text-xs text-muted-foreground">This episode is a private Google Drive file. If it asks for access, sign in to Google in this browser with the account that owns it.</p> : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A play button (or any clickable thumbnail passed as children) that opens the player. Safe inside links and draggable chips. */
export function VideoPreviewButton({ className, children, label = "Preview", ...preview }: VideoPreviewProps & { className?: string; label?: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        aria-label={"Preview video: " + preview.title}
        onPointerDown={stop}
        onKeyDown={stop}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
        className={className ?? "inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"}
      >
        {children ?? <><Play className="size-3.5 fill-current" aria-hidden /> {label}</>}
      </button>
      {open ? <VideoPreviewDialog {...preview} onClose={close} /> : null}
    </>
  );
}
