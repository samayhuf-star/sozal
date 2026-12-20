"use client";

import { Maximize2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Playable video on the Post Detail page, sized by its real aspect ratio (9:16, 1:1 or 16:9). */
export function PostVideoPlayer({ src, contentType }: { src: string; contentType?: string }) {
  const [ratio, setRatio] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const inlineRef = useRef<HTMLVideoElement>(null);
  const vertical = ratio !== null && ratio < 1;

  return (
    <div className="space-y-1.5">
      <div
        className={"relative overflow-hidden rounded-lg bg-black " + (vertical ? "w-full max-w-[16rem]" : "w-full max-w-xl")}
        style={{ aspectRatio: ratio ? String(ratio) : "9 / 16", maxHeight: "70vh" }}
      >
        <video
          ref={inlineRef}
          src={src}
          controls
          playsInline
          preload="metadata"
          className="absolute inset-0 size-full object-contain"
          onLoadedMetadata={(event) => {
            const v = event.currentTarget;
            if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
          }}
          onError={() => setFailed(true)}
        >
          {contentType ? <source src={src} type={contentType} /> : null}
        </video>
      </div>
      {failed ? (
        <p className="text-xs text-danger-ink">
          This video could not be loaded here. <a href={src} target="_blank" rel="noreferrer" className="underline">Open the video file</a>
        </p>
      ) : (
        <button
          type="button"
          onClick={() => {
            inlineRef.current?.pause();
            setExpanded(true);
          }}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          <Maximize2 className="size-3" aria-hidden /> Expand preview
        </button>
      )}
      {expanded ? <ExpandedPlayer src={src} ratio={ratio} onClose={() => setExpanded(false)} /> : null}
    </div>
  );
}

function ExpandedPlayer({ src, ratio, onClose }: { src: string; ratio: number | null; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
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
  const vertical = ratio !== null && ratio < 1;
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Video preview" className={"relative w-full " + (vertical ? "max-w-[min(26rem,calc(88vh*9/16))]" : "max-w-5xl")}>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close preview" className="absolute -top-1 right-0 z-10 grid size-9 -translate-y-full place-items-center rounded-lg bg-black/60 text-white hover:bg-black/80">
          <X className="size-5" />
        </button>
        <video src={src} controls autoPlay playsInline preload="metadata" className="max-h-[88vh] w-full rounded-lg bg-black object-contain" style={{ aspectRatio: ratio ? String(ratio) : undefined }} />
      </div>
    </div>
  );
}
