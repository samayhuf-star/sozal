"use client";

import { useState } from "react";
import { Play } from "lucide-react";

export type PostMediaItem = {
  id: string;
  url: string;
  kind: "IMAGE" | "VIDEO";
  contentType: string;
};

function isGif(item: PostMediaItem) {
  const type = item.contentType.toLowerCase();
  const url = item.url.toLowerCase();
  return type.includes("gif") || url.includes(".gif") || url.includes("format=gif");
}

function isPlayable(item: PostMediaItem) {
  return item.kind === "VIDEO" || isGif(item);
}

function mediaAlt(item: PostMediaItem, index: number, total: number) {
  if (item.kind === "VIDEO") return total > 1 ? `Video ${index + 1} of ${total}` : "Video";
  if (isGif(item)) return total > 1 ? `GIF ${index + 1} of ${total}` : "GIF";
  return total > 1 ? `Image ${index + 1} of ${total}` : "Image";
}

export function PostMediaPreview({
  media,
  compact = false,
  className,
}: {
  media: PostMediaItem[];
  compact?: boolean;
  className?: string;
}) {
  if (!media.length) return null;

  if (compact) {
    const first = media[0];
    return (
      <span className={`relative inline-block size-10 shrink-0 overflow-hidden rounded-md bg-secondary ${className ?? ""}`}>
        {first.kind === "VIDEO" ? (
          <video src={first.url} muted playsInline preload="metadata" className="size-full object-cover" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={first.url} alt="" className="size-full object-cover" />
        )}
        {isPlayable(first) ? (
          <span className="absolute inset-0 grid place-items-center bg-black/25">
            <Play className="size-3 fill-white text-white" />
          </span>
        ) : null}
        {media.length > 1 ? (
          <span className="absolute right-0.5 bottom-0.5 rounded bg-black/70 px-1 text-[9px] font-medium leading-4 text-white">
            {media.length}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <div className="mt-3 -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
      {media.map((item, index) => (
        <MediaTile key={item.id} item={item} alt={mediaAlt(item, index, media.length)} count={media.length} showCount={index === 0 && media.length > 1} />
      ))}
    </div>
  );
}

function MediaTile({
  item,
  alt,
  count,
  showCount,
}: {
  item: PostMediaItem;
  alt: string;
  count: number;
  showCount: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  const playable = isPlayable(item);

  if (playing && item.kind === "VIDEO") {
    return (
      <video
        src={item.url}
        className="h-28 w-44 shrink-0 rounded-xl bg-black object-contain"
        controls
        autoPlay
        playsInline
        onClick={(event) => event.stopPropagation()}
      />
    );
  }

  if (playing && isGif(item)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={item.url} alt={alt} className="h-28 w-auto max-w-[11rem] shrink-0 rounded-xl object-cover" onClick={(event) => event.stopPropagation()} />
    );
  }

  return (
    <button
      type="button"
      className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-secondary text-left sm:w-32"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (playable) setPlaying(true);
      }}
      aria-label={playable ? `Play ${alt}` : alt}
    >
      {item.kind === "VIDEO" ? (
        <video src={item.url} muted playsInline preload="metadata" className="size-full object-cover" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.url} alt={alt} className="size-full object-cover" />
      )}
      {playable ? (
        <span className="absolute inset-0 grid place-items-center bg-black/25">
          <span className="grid size-9 place-items-center rounded-full bg-black/70 text-white">
            <Play className="size-4 fill-white" />
          </span>
        </span>
      ) : null}
      {showCount ? (
        <span className="absolute right-1.5 bottom-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
          {count}
        </span>
      ) : null}
    </button>
  );
}
