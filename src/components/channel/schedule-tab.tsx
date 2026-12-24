/* eslint-disable @next/next/no-img-element */
"use client";

import { Clock, Film, Info, Play, Repeat, Video } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { VideoPreviewButton } from "@/components/video-preview";
import { fmtDate, type ScheduledItem, type ChannelData } from "@/components/channel/types";
import { formatDuration } from "@/lib/youtube/schedule-meta";

function isVertical(resolution: string) {
  const [w, h] = resolution.split("x").map(Number);
  return w < h;
}

function fmtBytes(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function fmtWhen(value: string, timeZone?: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "–";
  try {
    return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone });
  } catch {
    return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  }
}

type Media = ScheduledItem["media"][number];

function playableMedia(item: ScheduledItem): Media | undefined {
  return item.media.find((m) => m.status === "ready" && (m.kind === "VIDEO" || m.contentType.startsWith("video/")));
}

function previewProps(item: ScheduledItem, media: Media) {
  return {
    title: item.episode ?? item.title,
    url: `/api/media/file/${media.id}`,
    poster: media.thumbnailUrl,
    vertical: media.resolution ? isVertical(media.resolution) : true,
    badges: [item.status === "DRAFT" ? "Draft" : "Scheduled", ...(media.resolution ? [media.resolution] : [])],
    when: item.scheduledAt ? `Goes out ${fmtWhen(item.scheduledAt)}` : "No date set",
  };
}

function Thumb({ item }: { item: ScheduledItem }) {
  const media = item.media.find((m) => m.thumbnailUrl) ?? item.media[0];
  const [failed, setFailed] = useState(false);
  const duration = media?.durationSec ?? null;
  const playable = playableMedia(item);
  const frame = "relative block aspect-[9/16] w-20 shrink-0 overflow-hidden rounded-lg border border-border bg-secondary sm:w-24";
  const inner = (
    <>
      {media?.thumbnailUrl && !failed ? (
        <img src={media.thumbnailUrl} alt={item.episode ? `Thumbnail: ${item.episode}` : `Thumbnail: ${item.title}`} loading="lazy" className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
          <Film className="size-5" aria-hidden />
          <span className="px-1 text-center text-[10px] leading-tight">{media ? "No preview" : "No video"}</span>
        </div>
      )}
      {duration !== null && <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.5 text-[10px] font-medium text-white">{formatDuration(duration)}</span>}
      {playable ? <span className="absolute inset-0 grid place-items-center bg-black/10 transition-colors group-hover:bg-black/35"><span className="grid size-9 place-items-center rounded-full bg-black/70 text-white"><Play className="size-4 translate-x-px fill-current" aria-hidden /></span></span> : null}
    </>
  );
  return playable ? <VideoPreviewButton {...previewProps(item, playable)} className={"group cursor-pointer " + frame}>{inner}</VideoPreviewButton> : <div className={frame}>{inner}</div>;
}

function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text.trim()) return <p className="text-xs italic text-muted-foreground">No description stored.</p>;
  const long = text.length > 180 || text.split("\n").length > 3;
  return (
    <div className="text-xs leading-5 text-ink-secondary">
      <p className={`whitespace-pre-line ${open || !long ? "" : "line-clamp-2"}`}>{text}</p>
      {long && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-0.5 text-xs font-medium text-primary hover:underline" aria-expanded={open}>
          {open ? "Show less" : "Show full description"}
        </button>
      )}
    </div>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/60 px-1.5 py-0.5 text-[11px] text-ink-secondary">
      <span className="font-medium text-foreground">{label}:</span> {children}
    </span>
  );
}

export function Row({ item, dated }: { item: ScheduledItem; dated: boolean }) {
  const media = item.media[0];
  const playable = playableMedia(item);
  const captionRepeats = item.repeats.filter((r) => r.sameCaption);
  const mediaRepeats = item.repeats.filter((r) => r.sameMedia && !r.sameCaption);
  const connectedTargets = item.targets.filter((t) => t.connected);
  return (
    <li className="flex gap-3 px-3 py-3 sm:gap-4 sm:px-4">
      <Thumb item={item} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Course: {item.title}</p>
            <p className="break-words text-sm font-semibold text-foreground">{item.episode ?? item.title}</p>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${dated ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-secondary text-ink-secondary"}`}>{dated ? "Scheduled" : item.status === "DRAFT" ? "Draft" : "Date passed"}</span>
        </div>

        <p className="flex items-center gap-1 text-xs text-ink-secondary">
          <Clock className="size-3.5 shrink-0" aria-hidden />
          {dated && item.scheduledAt ? (
            <>
              {fmtWhen(item.scheduledAt)} <span className="text-muted-foreground">({fmtWhen(item.scheduledAt, item.timezone)} {item.timezone})</span>
            </>
          ) : item.scheduledAt ? (
            `Date passed: ${fmtDate(item.scheduledAt)}`
          ) : (
            "No date set"
          )}
        </p>

        {playable ? <VideoPreviewButton {...previewProps(item, playable)} label="Preview video" /> : null}

        <Description text={item.description} />

        {item.hashtags.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {item.hashtags.map((tag) => (
              <span key={tag} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">#{tag}</span>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">Tags: none stored</p>
        )}

        <div className="flex flex-wrap gap-1.5">
          <Meta label="Length">{formatDuration(media?.durationSec ?? null)}</Meta>
          {media?.resolution && <Meta label="Size">{media.resolution}{isVertical(media.resolution) ? " (vertical)" : ""}</Meta>}
          <Meta label="Visibility">{item.publishVisibility === "public" ? "Public (set on publish)" : item.publishVisibility}</Meta>
          {media ? (
            <Meta label="Video file">
              <span className="break-all">{media.filename}</span> · {fmtBytes(media.sizeBytes)} · {media.status}
            </Meta>
          ) : (
            <Meta label="Video file">none attached</Meta>
          )}
          {connectedTargets.length > 0 && <Meta label="YouTube">{connectedTargets.map((t) => `${t.account} (${t.status.toLowerCase()})`).join(", ")}</Meta>}
          {item.fullVideo && (
            <Meta label="Full video">
              <a href={item.fullVideo.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{item.fullVideo.title ?? item.fullVideo.url}</a>
            </Meta>
          )}
        </div>

        {(captionRepeats.length > 0 || mediaRepeats.length > 0) && (
          <p className="flex items-start gap-1 text-[11px] text-amber-700">
            <Repeat className="mt-0.5 size-3 shrink-0" aria-hidden />
            <span>
              {captionRepeats.length > 0 && <>Same caption as the post scheduled {captionRepeats.map((r) => (r.scheduledAt ? fmtWhen(r.scheduledAt) : "earlier")).join(", ")}. </>}
              {mediaRepeats.length > 0 && <>Same video file as {mediaRepeats.length} earlier scheduled {mediaRepeats.length === 1 ? "post" : "posts"}.</>}
            </span>
          </p>
        )}
      </div>
    </li>
  );
}

function List({ items, empty, dated }: { items: ScheduledItem[]; empty: string; dated: boolean }) {
  if (items.length === 0) return <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {items.map((item) => (
        <Row key={item.id} item={item} dated={dated} />
      ))}
    </ul>
  );
}

export function ScheduleTab({ data }: { data: ChannelData }) {
  const { schedule } = data;
  const repeated = schedule.upcoming.filter((item) => item.repeats.some((r) => r.sameCaption)).length;
  return (
    <div className="space-y-6">
      <div className="flex gap-3 rounded-xl border border-border bg-card p-4 text-sm leading-6 text-ink-secondary">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p>
          This list shows YouTube posts scheduled <strong className="text-foreground">in Sozal</strong>. Videos scheduled directly in YouTube Studio are not visible here, because that needs a YouTube Data API key or a Google OAuth connection, which is not configured yet
          {schedule.hasYouTubeApiKey ? " (an API key is set, but it only reads public data)" : ""}. Each row shows the course (post title) and the episode headline (first line of the YouTube caption), plus the stored video details.
        </p>
      </div>
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Video className="size-4 text-primary" aria-hidden /> Upcoming scheduled ({schedule.upcoming.length})
          </h2>
          <Link href="/dashboard" className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover">Schedule a new video</Link>
        </div>
        {repeated > 0 && (
          <p className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {repeated} of these {schedule.upcoming.length} scheduled posts repeat the caption of an earlier scheduled post. They are separate scheduled posts in Sozal, marked below.
          </p>
        )}
        <List items={schedule.upcoming} dated empty="Nothing scheduled for YouTube in Sozal." />
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold text-foreground">Drafts without a date ({schedule.undatedDrafts.length})</h2>
        <p className="mb-2 text-xs text-muted-foreground">These are saved drafts. They will not publish until you give them a date.</p>
        <List items={schedule.undatedDrafts} dated={false} empty="No undated YouTube drafts." />
      </section>
    </div>
  );
}
