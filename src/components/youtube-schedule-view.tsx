/* eslint-disable @next/next/no-img-element */
"use client";

import { CalendarClock, Check, Sparkles, ChevronDown, ChevronUp, ExternalLink, Film, Loader2, Pencil, Play, RefreshCw, ShieldCheck, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { parseHashtagInput, scoreVideoPost, type VideoScore } from "@/lib/youtube/post-score";
import { VideoPreviewDialog } from "@/components/video-preview";
import { fitTags, youtubeChecklist } from "@/lib/youtube/metadata-rules";
import type { Decision } from "@/lib/youtube/approval";
import { resolveAnalysis, type ThumbnailAnalysis } from "@/lib/youtube/thumbnail-analysis";
import type { VideoForm } from "@/lib/youtube/video-form";
import type { VideoItem } from "@/lib/youtube/video-items";

export interface EpisodeMeta {
  ok: boolean;
  error?: string;
  note?: string;
  fetchedAt?: string;
  stale?: boolean;
  warning?: string | null;
  sourceUrl: string;
  feedUrl: string;
  removedAgenticAi?: number;
}

const RANGES = [14, 15, 30] as const;
const FORMS: Array<{ id: VideoForm; label: string }> = [
  { id: "long", label: "Long videos" },
  { id: "short", label: "Shorts" },
];
const DAY_MS = 24 * 60 * 60 * 1000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

const dhakaDay = (value: string | number) => new Date(new Date(value).getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);

function dayLabel(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

function whenLabel(iso: string | null) {
  if (!iso) return "No date";
  return new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }) + " BDT";
}

const DECISION_STYLE: Record<Decision, string> = {
  PENDING: "border-amber-300 bg-amber-50 text-amber-800",
  APPROVED: "border-emerald-300 bg-emerald-50 text-emerald-800",
  REMOVED: "border-red-300 bg-red-50 text-red-800",
};
const DECISION_LABEL: Record<Decision, string> = { PENDING: "Pending Approval", APPROVED: "Approved", REMOVED: "Removed" };

function scoreTone(score: number) {
  return score >= 90 ? "border-emerald-400 bg-emerald-100 text-emerald-900" : score >= 75 ? "border-emerald-300 bg-emerald-50 text-emerald-800" : score >= 50 ? "border-amber-300 bg-amber-50 text-amber-800" : "border-red-300 bg-red-50 text-red-800";
}

function scoreOf(item: Pick<VideoItem, "title" | "description" | "hashtags" | "thumbnailUrl" | "course" | "thumbnailAnalysis" | "siblingTitles" | "ownerRating" | "similarPerformance">): VideoScore {
  return scoreVideoPost({ title: item.title, description: item.description, hashtags: item.hashtags, thumbnailUrl: item.thumbnailUrl, course: item.course, thumbnailAnalysis: item.thumbnailAnalysis, siblingTitles: item.siblingTitles, ownerRating: item.ownerRating, similarPerformance: item.similarPerformance });
}

function ScoreBreakdown({ score }: { score: VideoScore }) {
  return (
    <ul className="space-y-1.5 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
      {score.factors.map((factor) => (
        <li key={factor.key}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">{factor.label} <span className="font-normal text-muted-foreground">({factor.score === null ? "not counted" : factor.effectiveWeight + "%"})</span></span>
            <span className="font-semibold text-foreground">{factor.score === null ? "n/a" : factor.score + " / 100"}</span>
          </div>
          {factor.score !== null ? <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden><div className={"h-full " + (factor.score >= 75 ? "bg-emerald-500" : factor.score >= 50 ? "bg-amber-500" : "bg-red-500")} style={{ width: factor.score + "%" }} /></div> : null}
          <p className="mt-0.5 break-words text-ink-secondary">{factor.reason}</p>
        </li>
      ))}
      <li className="border-t border-border pt-1.5 text-[11px] text-muted-foreground">Overall = weighted average. Parts that cannot be judged yet are left out and the rest count for more.</li>
    </ul>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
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
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/60 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={"w-full rounded-2xl border border-border bg-card shadow-xl " + (wide ? "max-w-3xl" : "max-w-lg")}>
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="min-w-0 truncate text-sm font-semibold text-foreground">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-lg text-ink-secondary hover:bg-secondary"><X className="size-4" /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

function Chips({ tags }: { tags: string[] }) {
  if (tags.length === 0) return <p className="text-[11px] italic text-muted-foreground">No hashtags yet.</p>;
  return (
    <div className="flex flex-wrap gap-1">
      {tags.map((tag) => <span key={tag} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">#{tag}</span>)}
    </div>
  );
}

function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text.trim()) return <p className="text-xs italic text-muted-foreground">No description yet. Nothing has been written for this video.</p>;
  const long = text.length > 180 || text.split("\n").length > 3;
  return (
    <div className="text-xs leading-5 text-ink-secondary">
      <p className={"whitespace-pre-line break-words " + (open || !long ? "" : "line-clamp-2")}>{text}</p>
      {long ? <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-0.5 text-xs font-medium text-primary hover:underline">{open ? "Show less" : "Show full description"}</button> : null}
    </div>
  );
}

function Thumb({ item, onPreview, size = "card" }: { item: VideoItem; onPreview?: () => void; size?: "card" | "modal" }) {
  const [failed, setFailed] = useState(false);
  const vertical = item.isShort || (item.kind === "post" && item.durationSec === null);
  const frame = "relative flex shrink-0 self-start items-center justify-center overflow-hidden rounded-lg border border-border bg-black/90 text-muted-foreground " + (size === "card" ? (vertical ? "aspect-[9/16] w-24 sm:w-28" : "aspect-video w-28 sm:w-36") : "aspect-video w-full");
  const inner = (
    <>
      {item.thumbnailUrl && !failed ? (
        <img src={item.thumbnailUrl} alt={"Thumbnail: " + item.title} loading="lazy" className="h-full w-full object-contain" onError={() => setFailed(true)} />
      ) : (
        <div className="flex flex-col items-center gap-1 px-1 text-center text-white/70"><Film className="size-5" aria-hidden /><span className="text-[10px] leading-tight">{item.videoUrl ? "No preview image" : "No thumbnail yet"}</span></div>
      )}
      {item.duration ? <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.5 text-[10px] font-medium text-white">{item.duration}</span> : null}
      {item.videoUrl && onPreview ? <span className="absolute inset-0 grid place-items-center bg-black/10 transition-colors group-hover:bg-black/30"><span className="grid size-10 place-items-center rounded-full bg-black/70 text-white shadow"><Play className="size-5 translate-x-px" aria-hidden /></span></span> : null}
    </>
  );
  if (item.videoUrl && onPreview) {
    return <button type="button" onClick={onPreview} aria-label={"Preview video: " + item.title} className={"group cursor-pointer " + frame}>{inner}</button>;
  }
  return <div className={frame}>{inner}</div>;
}

interface CardProps {
  item: VideoItem;
  selected: boolean;
  canDecide: boolean;
  busy: boolean;
  onSelect: (checked: boolean) => void;
  onAction: (action: "approve" | "remove" | "reset") => void;
  onOptimize: () => void;
  onUndo: () => void;
  onEdit: () => void;
  onSchedule: () => void;
  onPreview: () => void;
}

function noPreviewReason(item: VideoItem): string {
  return item.kind === "feed"
    ? "the shared schedule feed has no video file URL for this episode yet (its video_url is empty" + (/rendered/i.test(item.sourceStatus) ? ", although it is marked rendered" : "") + "). It will play here once the feed provides one."
    : "this post has no video file attached.";
}

function OptimizeNote({ log, kind }: { log: NonNullable<VideoItem["optimize"]>; kind: VideoItem["kind"] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 text-left font-medium">
        <span className="inline-flex items-center gap-1"><Sparkles className="size-3.5" aria-hidden /> {log.restored ? "Original text restored" : (log.auto ? "Auto-optimized" : "Optimized") + ": score " + log.before + " → " + log.after}{log.restored ? "" : log.changes.length ? " · " + log.changes.length + " change" + (log.changes.length === 1 ? "" : "s") : " · nothing needed"}</span>
        {log.changes.length ? (open ? <ChevronUp className="size-3" aria-hidden /> : <ChevronDown className="size-3" aria-hidden />) : null}
      </button>
      {open && log.changes.length ? <ul className="mt-1.5 list-disc space-y-0.5 pl-4 break-words">{log.changes.map((change) => <li key={change}>{change}</li>)}</ul> : null}
      {log.at ? <p className="mt-1 text-[10px] text-violet-700">Saved {new Date(log.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })} BDT. {kind === "post" ? "YouTube gets this text. Other networks keep their own captions." : "Saved in this schedule."}</p> : null}
    </div>
  );
}

function VideoCard({ item, selected, canDecide, busy, onSelect, onAction, onOptimize, onUndo, onEdit, onSchedule, onPreview }: CardProps) {
  const [showScore, setShowScore] = useState(false);
  const score = useMemo(() => scoreOf(item), [item]);
  const removed = item.decision === "REMOVED";
  const button = "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium disabled:opacity-50 ";
  return (
    <li className={"flex gap-3 px-3 py-3 sm:gap-4 sm:px-4 " + (removed ? "opacity-70" : "")}>
      <div className="flex flex-col items-center gap-2 pt-1">
        <input type="checkbox" checked={selected} onChange={(event) => onSelect(event.target.checked)} aria-label={"Select " + item.title} className="size-4 accent-[var(--primary,#4f46e5)]" />
      </div>
      <Thumb item={item} onPreview={item.videoUrl ? onPreview : undefined} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {item.course ? "Course: " + item.course + (item.episodeLabel ? " · " + item.episodeLabel : "") : "Sozal post" + (item.brand ? " · " + item.brand : "")}
            </p>
            <p className="break-words text-sm font-semibold text-foreground">{item.title}{item.edited ? <span className="ml-1.5 rounded bg-secondary px-1 py-0.5 text-[10px] font-medium text-ink-secondary">edited</span> : null}</p>
            {item.subtitle ? <p className="break-words text-xs text-ink-secondary">{item.subtitle}</p> : null}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setShowScore((v) => !v)} aria-expanded={showScore} aria-label={(score.estimate ? "Estimated post score " : "Post score ") + score.overall + " out of 100. Show breakdown"} className={"inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold " + scoreTone(score.overall)}>
              {score.overall} / 100{score.estimate ? " est." : ""} {showScore ? <ChevronUp className="size-3" aria-hidden /> : <ChevronDown className="size-3" aria-hidden />}
            </button>
            <span className={"rounded-full border px-2 py-0.5 text-xs font-medium " + DECISION_STYLE[item.decision]}>{DECISION_LABEL[item.decision]}</span>
          </div>
        </div>

        <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-secondary">
          <CalendarClock className="size-3.5 shrink-0" aria-hidden />
          <span>{whenLabel(item.publishAt)}</span>
          <span className="text-muted-foreground">· {item.sourceStatus}</span>
          {item.duration ? <span className="text-muted-foreground">· {item.duration}</span> : null}
          {item.mediaLabel ? <span className="break-all text-muted-foreground">· {item.mediaLabel}</span> : null}
        </p>

        <Description text={item.description} />
        <Chips tags={item.hashtags} />
        {item.tags.length ? <p className="break-words text-[11px] text-ink-secondary"><span className="font-medium text-foreground">Tags:</span> {item.tags.join(", ")}</p> : null}
        {item.accounts.length > 0 ? <p className="text-[11px] text-muted-foreground">Goes to: {item.accounts.join(", ")}</p> : null}
        {item.note ? <p className="text-[11px] text-muted-foreground">{item.note}</p> : null}
        {!item.videoUrl ? <p className="text-[11px] text-muted-foreground">Preview unavailable: {noPreviewReason(item)}</p> : null}
        {item.optimize ? <OptimizeNote log={item.optimize} kind={item.kind} /> : null}
        {item.optimize || showScore ? <Checklist item={item} /> : null}
        {showScore ? <ScoreBreakdown score={score} /> : null}

        <div className="flex flex-wrap gap-1.5">
          {item.videoUrl ? (
            <button type="button" onClick={onPreview} className={button + "border-border bg-card text-foreground hover:bg-secondary"}><Play className="size-3.5" aria-hidden /> Preview video</button>
          ) : (
            <button type="button" disabled aria-disabled="true" title={noPreviewReason(item)} className={button + "border-border bg-card text-muted-foreground"}><Play className="size-3.5" aria-hidden /> Preview unavailable</button>
          )}
          {canDecide ? (
            <>
              {item.decision !== "APPROVED" && !removed ? <button type="button" disabled={busy} onClick={() => onAction("approve")} className={button + "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"}><Check className="size-3.5" aria-hidden /> Approve</button> : null}
              {removed ? (
                <button type="button" disabled={busy} onClick={() => onAction("reset")} className={button + "border-border bg-card text-foreground hover:bg-secondary"}><Undo2 className="size-3.5" aria-hidden /> Undo remove</button>
              ) : (
                <>
                  {item.decision === "APPROVED" ? <button type="button" disabled={busy} onClick={() => onAction("reset")} className={button + "border-border bg-card text-foreground hover:bg-secondary"}><Undo2 className="size-3.5" aria-hidden /> Back to pending</button> : null}
                  <button type="button" disabled={busy} onClick={() => onAction("remove")} className={button + "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"}><Trash2 className="size-3.5" aria-hidden /> Remove</button>
                </>
              )}
              {!removed ? <button type="button" disabled={busy} onClick={onOptimize} title="Rewrites the title and description, and adds hashtags, tags and a thumbnail" className={button + "border-violet-300 bg-violet-50 text-violet-800 hover:bg-violet-100"}><Sparkles className="size-3.5" aria-hidden /> {score.overall >= 90 ? "Re-optimize" : "Optimize"}</button> : null}
              {!removed && item.optimize?.canUndo ? <button type="button" disabled={busy} onClick={onUndo} className={button + "border-border bg-card text-foreground hover:bg-secondary"}><Undo2 className="size-3.5" aria-hidden /> Undo optimize</button> : null}
              {!removed ? <button type="button" disabled={busy} onClick={onEdit} className={button + "border-border bg-card text-foreground hover:bg-secondary"}><Pencil className="size-3.5" aria-hidden /> Edit</button> : null}
              {!removed ? <button type="button" disabled={busy} onClick={onSchedule} className={button + "border-border bg-card text-foreground hover:bg-secondary"}><CalendarClock className="size-3.5" aria-hidden /> Schedule for later</button> : null}
            </>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function EditForm({ item, onSave, onCancel, busy }: { item: VideoItem; onSave: (values: { title: string; description: string; hashtags: string[]; tags: string[]; thumbnailUrl: string; publishAt: string }) => void; onCancel: () => void; busy: boolean }) {
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description);
  const [tagText, setTagText] = useState(item.hashtags.map((t) => "#" + t).join(" "));
  const [videoTags, setVideoTags] = useState(item.tags.join(", "));
  const [thumb, setThumb] = useState(item.thumbnailUrl ?? "");
  const [publishAt, setPublishAt] = useState(item.publishAtLocal);
  const tags = useMemo(() => parseHashtagInput(tagText), [tagText]);
  const thumbUrl = thumb.trim();
  const [measured, setMeasured] = useState<ThumbnailAnalysis | null>(item.thumbnailAnalysis ?? null);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const broken = brokenUrl === thumbUrl;
  // Measure a new image URL on the server (size, brightness, contrast) a moment after typing stops.
  useEffect(() => {
    if (!/^https:\/\//i.test(thumbUrl) || (item.thumbnailAnalysis && item.thumbnailAnalysis.kind !== "none" && item.thumbnailAnalysis.url === thumbUrl)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/youtube-schedule/thumb-analysis?url=" + encodeURIComponent(thumbUrl), { signal: controller.signal })
        .then((response) => (response.ok ? (response.json() as Promise<{ analysis: ThumbnailAnalysis }>) : null))
        .then((json) => { if (json) setMeasured(json.analysis); })
        .catch(() => undefined);
    }, 600);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [thumbUrl, item.thumbnailAnalysis]);
  const live = useMemo(() => scoreVideoPost({ title, description, hashtags: tags, thumbnailUrl: thumbUrl || null, course: item.course, thumbnailAnalysis: resolveAnalysis(thumbUrl, measured), siblingTitles: item.siblingTitles, ownerRating: item.ownerRating, similarPerformance: item.similarPerformance }), [title, description, tags, thumbUrl, item.course, item.siblingTitles, item.ownerRating, item.similarPerformance, measured]);
  const field = "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm";
  const label = "mb-1 block text-xs font-medium text-ink-secondary";
  return (
    <form className="grid gap-4 md:grid-cols-[1fr_16rem]" onSubmit={(event) => { event.preventDefault(); onSave({ title, description, hashtags: tags, tags: fitTags(videoTags.split(","), 60), thumbnailUrl: thumb.trim(), publishAt }); }}>
      <div className="space-y-3">
        <label className="block"><span className={label}>Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} className={field} required /></label>
        <label className="block"><span className={label}>Description / content</span><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={7} maxLength={5000} className={field} placeholder="What the video covers, what viewers learn, a call to action" /></label>
        <label className="block"><span className={label}>Hashtags</span><input value={tagText} onChange={(e) => setTagText(e.target.value)} className={field} placeholder="#seo #coldemail #ai" /><span className="mt-1 block text-[11px] text-muted-foreground">{tags.length} valid tag{tags.length === 1 ? "" : "s"}: letters, numbers and _ only.</span></label>
        <label className="block"><span className={label}>YouTube tags (separated by commas)</span><textarea value={videoTags} onChange={(e) => setVideoTags(e.target.value)} rows={2} maxLength={600} className={field} placeholder="cold email tutorial, email deliverability" /><span className="mt-1 block text-[11px] text-muted-foreground">Hidden from viewers. YouTube allows 500 characters in total.</span></label>
        <div>
          <span className={label}>Thumbnail preview</span>
          <div className="flex aspect-video w-full max-w-sm items-center justify-center overflow-hidden rounded-lg border border-border bg-black/90">
            {thumbUrl && !broken ? <img src={thumbUrl} alt={"Thumbnail preview: " + title} className="h-full w-full object-contain" onError={() => setBrokenUrl(thumbUrl)} /> : <span className="px-2 text-center text-xs text-white/70">{thumbUrl ? "This URL did not load as an image." : "No thumbnail yet."}</span>}
          </div>
        </div>
        <label className="block"><span className={label}>Thumbnail image URL (https)</span><input value={thumb} onChange={(e) => setThumb(e.target.value)} className={field} placeholder="https://…/thumbnail.jpg" inputMode="url" /></label>
        <label className="block"><span className={label}>Publish date and time (BDT, Asia/Dhaka)</span><input type="datetime-local" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} className={field} /></label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="rounded-lg border border-border px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-secondary">Cancel</button>
          <button type="submit" disabled={busy || !title.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60">{busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Save changes</button>
        </div>
      </div>
      <div className="space-y-2">
        <div className={"rounded-xl border px-3 py-2 text-center " + scoreTone(live.overall)}><p className="text-[11px] font-medium uppercase tracking-wide">{live.estimate ? "Estimate" : "Post score"}</p><p className="text-3xl font-bold">{live.overall} / 100</p>{live.estimate ? <p className="text-[11px]">Capped at 80 until you rate it or it has real views.</p> : null}</div>
        <ScoreBreakdown score={live} />
      </div>
    </form>
  );
}

function ScheduleForm({ count, onApply, onCancel, busy }: { count: number; onApply: (request: { mode: "shift"; days: number } | { mode: "set"; at: string }) => void; onCancel: () => void; busy: boolean }) {
  const [mode, setMode] = useState<"shift" | "set">("shift");
  const [days, setDays] = useState("7");
  const [at, setAt] = useState("");
  const valid = mode === "shift" ? Number.isFinite(Number(days)) && Number(days) !== 0 : Boolean(at);
  return (
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onApply(mode === "shift" ? { mode, days: Number(days) } : { mode, at }); }}>
      <p className="text-sm text-ink-secondary">Move {count} selected video{count === 1 ? "" : "s"}. Their spacing (for example one a day) stays the same.</p>
      <label className="flex items-center gap-2 text-sm"><input type="radio" checked={mode === "shift"} onChange={() => setMode("shift")} /> Push forward by <input type="number" value={days} onChange={(e) => setDays(e.target.value)} disabled={mode !== "shift"} className="w-20 rounded-lg border border-border bg-card px-2 py-1 text-sm" step="1" min="-365" max="365" /> days</label>
      <label className="flex flex-wrap items-center gap-2 text-sm"><input type="radio" checked={mode === "set"} onChange={() => setMode("set")} /> Start the first one on <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} disabled={mode !== "set"} className="rounded-lg border border-border bg-card px-2 py-1 text-sm" /> <span className="text-xs text-muted-foreground">(BDT)</span></label>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} className="rounded-lg border border-border px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-secondary">Cancel</button>
        <button type="submit" disabled={busy || !valid} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60">{busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Reschedule</button>
      </div>
      <p className="text-xs text-muted-foreground">Rescheduling never approves a video. Approval is separate.</p>
    </form>
  );
}

/** The points YouTube uploads are judged on, each with a pass or what to fix. */
function Checklist({ item }: { item: VideoItem }) {
  const list = youtubeChecklist(item);
  const passed = list.filter((check) => check.ok).length;
  return (
    <div className="rounded-lg border border-border bg-secondary/40 p-3 text-xs">
      <p className="mb-1.5 font-medium text-foreground">YouTube checklist: {passed} of {list.length} ready</p>
      <ul className="grid gap-1 sm:grid-cols-2">
        {list.map((check) => (
          <li key={check.label} className="flex items-start gap-1.5">
            {check.ok ? <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" aria-label="Ready" /> : <X className="mt-0.5 size-3.5 shrink-0 text-red-600" aria-label="Needs work" />}
            <span className="min-w-0"><span className="font-medium text-foreground">{check.label}</span> <span className="text-ink-secondary">{check.detail}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PreviewItem({ item, onClose }: { item: VideoItem; onClose: () => void }) {
  const score = useMemo(() => scoreOf(item), [item]);
  return (
    <VideoPreviewDialog
      title={item.title}
      url={item.videoUrl ?? ""}
      poster={item.thumbnailUrl}
      vertical={item.isShort}
      badges={[DECISION_LABEL[item.decision], item.kind === "post" ? (item.isShort ? "Short" : "Video") : "Course episode"]}
      facts={[{ label: score.estimate ? "Est. score" : "Score", value: String(score.overall) }, { label: "Length", value: item.duration ?? "–" }, { label: "Tags", value: String(item.tags.length) }]}
      when={"Goes out " + whenLabel(item.publishAt)}
      onClose={onClose}
    >
      <Description text={item.description} />
      <Chips tags={item.hashtags} />
    </VideoPreviewDialog>
  );
}

type ModalState = null | { type: "edit"; key: string } | { type: "schedule"; keys: string[] } | { type: "preview"; key: string };

export function YoutubeScheduleView({ episodes, items: allItems, widened, nowIso, canDecide }: { episodes: EpisodeMeta; items: VideoItem[]; widened: boolean; nowIso: string; canDecide: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [range, setRange] = useState<(typeof RANGES)[number]>(14);
  const [filter, setFilter] = useState<"active" | "PENDING" | "APPROVED" | "REMOVED">("active");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<ModalState>(null);
  const [busy, setBusy] = useState(false);
  const closeModal = useCallback(() => setModal(null), []);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const now = new Date(nowIso).getTime();
  const today = dhakaDay(now);
  const lastDay = dhakaDay(now + (range - 1) * DAY_MS);
  // Opens on the tab that has something coming up; long videos first when both do.
  const [form, setForm] = useState<VideoForm>(() => (allItems.some((item) => item.form === "long" && item.decision !== "REMOVED" && (!item.publishAt || dhakaDay(item.publishAt) >= today)) ? "long" : "short"));
  const items = allItems.filter((item) => item.form === form);

  // Counts follow the chosen 14/15/30-day window, so they always match the list below.
  const inRange = (item: VideoItem) => !item.publishAt || (dhakaDay(item.publishAt) >= today && dhakaDay(item.publishAt) <= lastDay);
  const counts = { PENDING: 0, APPROVED: 0, REMOVED: 0 } as Record<Decision, number>;
  const later = { PENDING: 0, APPROVED: 0, REMOVED: 0 } as Record<Decision, number>;
  for (const item of items) {
    if (inRange(item)) counts[item.decision] += 1;
    else if (item.publishAt && dhakaDay(item.publishAt) > lastDay) later[item.decision] += 1;
  }

  const matches = (item: VideoItem) => (filter === "active" ? item.decision !== "REMOVED" : item.decision === filter) && inRange(item);
  const visible = items.filter(matches);
  // Bulk actions must never touch videos on the tab that is not showing.
  const switchForm = (next: VideoForm) => {
    if (next === form) return;
    setForm(next);
    setSelected(new Set());
  };
  const byKey = new Map(items.map((item) => [item.key, item]));
  const visibleKeys = visible.map((item) => item.key);
  const allSelected = visibleKeys.length > 0 && visibleKeys.every((key) => selected.has(key));

  async function post(body: unknown, doneText: string) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/youtube-schedule/decisions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await response.json().catch(() => null)) as { ok?: boolean; results?: Array<{ key: string; ok: boolean; error?: string; optimized?: { before: number; after: number; changes: string[] } }>; error?: { message?: string } } | null;
      if (!response.ok || !json?.results) throw new Error(json?.error?.message ?? "The request failed (HTTP " + response.status + ").");
      const failed = json.results.filter((r) => !r.ok);
      const okKeys = json.results.filter((r) => r.ok).map((r) => r.key);
      setSelected((current) => { const next = new Set(current); for (const key of okKeys) next.delete(key); return next; });
      const opt = json.results.filter((r) => r.ok && r.optimized).map((r) => r.optimized!);
      const optText = opt.length ? " Average score " + Math.round(opt.reduce((t, o) => t + o.before, 0) / opt.length) + " → " + Math.round(opt.reduce((t, o) => t + o.after, 0) / opt.length) + "." : "";
      setMessage(failed.length === 0 ? { tone: "ok", text: doneText + optText } : { tone: "error", text: okKeys.length + " done, " + failed.length + " failed: " + [...new Set(failed.map((r) => r.error))].join("; ") });
      if (failed.length === 0) setModal(null);
      startTransition(() => router.refresh());
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "The request failed." });
    } finally {
      setBusy(false);
    }
  }

  const act = (keys: string[], action: "approve" | "remove" | "reset") =>
    post({ action, keys }, (action === "approve" ? "Approved " : action === "remove" ? "Removed " : "Reset to pending: ") + keys.length + " video" + (keys.length === 1 ? "" : "s") + ".");

  /** One request per video: each takes up to a minute, so progress is shown and one failure never stops the rest. */
  async function optimizeMany(keys: string[]) {
    setBusy(true);
    const done: Array<{ before: number; after: number }> = [];
    const errors: string[] = [];
    for (const [index, key] of keys.entries()) {
      setMessage({ tone: "ok", text: "Optimizing " + (keys.length > 1 ? index + 1 + " of " + keys.length : "this video") + ": title, description, hashtags, tags and thumbnail. This can take up to a minute per video." });
      try {
        const response = await fetch("/api/youtube-schedule/decisions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "optimize", keys: [key] }) });
        const json = (await response.json().catch(() => null)) as { results?: Array<{ ok: boolean; error?: string; optimized?: { before: number; after: number } }>; error?: { message?: string } } | null;
        const result = json?.results?.[0];
        if (!response.ok || !result?.ok || !result.optimized) throw new Error(result?.error ?? json?.error?.message ?? "the request failed (HTTP " + response.status + ")");
        done.push(result.optimized);
        setSelected((current) => { const next = new Set(current); next.delete(key); return next; });
      } catch (error) {
        errors.push((byKey.get(key)?.title ?? key) + ": " + (error instanceof Error ? error.message : "failed"));
      }
    }
    const average = (pick: "before" | "after") => Math.round(done.reduce((total, item) => total + item[pick], 0) / Math.max(1, done.length));
    const text = done.length ? "Optimized " + done.length + " video" + (done.length === 1 ? "" : "s") + ". Score " + average("before") + " → " + average("after") + ". Open the purple note on a video to see what changed." : "";
    setMessage(errors.length ? { tone: "error", text: [text, errors.length + " failed. " + errors.slice(0, 3).join("; ")].filter(Boolean).join(" ") } : { tone: "ok", text });
    setBusy(false);
    startTransition(() => router.refresh());
  }

  async function refreshFeed() {
    setBusy(true);
    try {
      await fetch("/api/youtube-schedule/episodes?refresh=1", { cache: "no-store" });
      startTransition(() => router.refresh());
    } finally {
      setBusy(false);
    }
  }

  const feedItems = visible.filter((item) => item.kind === "feed");
  const postItems = visible.filter((item) => item.kind === "post");
  const nextFeed = items.filter((item) => item.kind === "feed" && item.publishAt && dhakaDay(item.publishAt) > lastDay && (filter === "active" ? item.decision !== "REMOVED" : item.decision === filter)).sort((a, b) => (a.publishAt as string).localeCompare(b.publishAt as string))[0];
  const gaps: string[] = [];
  const covered = new Set(feedItems.filter((i) => i.publishAt).map((i) => dhakaDay(i.publishAt as string)));
  for (let i = 0; i < range; i += 1) {
    const day = dhakaDay(now + i * DAY_MS);
    if (!covered.has(day)) gaps.push(day);
  }

  const renderGroup = (list: VideoItem[]) => {
    const groups = new Map<string, VideoItem[]>();
    for (const item of list) groups.set(item.publishAt ? dhakaDay(item.publishAt) : "none", [...(groups.get(item.publishAt ? dhakaDay(item.publishAt) : "none") ?? []), item]);
    return [...groups.keys()].sort().map((day) => (
      <div key={day}>
        <p className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground">
          <CalendarClock className="size-4 text-primary" aria-hidden />
          {day === "none" ? "No date" : dayLabel(day)}
          <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">{groups.get(day)!.length} video{groups.get(day)!.length === 1 ? "" : "s"}</span>
        </p>
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {groups.get(day)!.map((item) => (
            <VideoCard
              key={item.key}
              item={item}
              selected={selected.has(item.key)}
              canDecide={canDecide}
              busy={busy || pending}
              onSelect={(checked) => setSelected((current) => { const next = new Set(current); if (checked) next.add(item.key); else next.delete(item.key); return next; })}
              onAction={(action) => void act([item.key], action)}
              onOptimize={() => void optimizeMany([item.key])}
              onUndo={() => void post({ action: "undo-optimize", keys: [item.key] }, "Your original text is back.")}
              onEdit={() => setModal({ type: "edit", key: item.key })}
              onSchedule={() => setModal({ type: "schedule", keys: [item.key] })}
              onPreview={() => setModal({ type: "preview", key: item.key })}
            />
          ))}
        </ul>
      </div>
    ));
  };

  const modalItem = modal && (modal.type === "edit" || modal.type === "preview") ? byKey.get(modal.key) : undefined;
  const selectedKeys = [...selected].filter((key) => byKey.has(key));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">YouTube Schedule</h1>
          <p className="mt-1 text-sm text-ink-secondary">One video a day on YouTube. Days and times are Asia/Dhaka (BDT).</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Days ahead" className="inline-flex overflow-hidden rounded-lg border border-border bg-card text-sm">
            {RANGES.map((value) => (
              <button key={value} type="button" onClick={() => setRange(value)} aria-pressed={range === value} className={"px-3 py-2 font-medium " + (range === value ? "bg-primary text-primary-foreground" : "text-ink-secondary hover:bg-secondary")}>{value} days</button>
            ))}
          </div>
          <button type="button" onClick={() => void refreshFeed()} disabled={busy || pending} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-secondary disabled:opacity-60">
            {busy || pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />} Refresh
          </button>
        </div>
      </header>

      <div className="flex gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm leading-6 text-emerald-900" role="note">
        <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
        <p>
          <strong>Samay Approval Gate is on.</strong> No video is scheduled or published to YouTube without Samay&apos;s explicit approval. Every video starts as <strong>Pending Approval</strong>; only Approved videos can go out.
          {canDecide ? "" : " You can view the schedule, but only Samay can approve, remove or edit videos."}
        </p>
      </div>

      {message ? <p role={message.tone === "error" ? "alert" : "status"} className={"rounded-lg border px-3 py-2 text-sm " + (message.tone === "error" ? "border-danger-border bg-danger-soft text-danger-ink" : "border-emerald-300 bg-emerald-50 text-emerald-900")}>{message.text}</p> : null}

      <div role="tablist" aria-label="Video type" className="flex gap-1 border-b border-border">
        {FORMS.map(({ id, label }) => (
          <button key={id} id={"yt-tab-" + id} role="tab" type="button" aria-selected={form === id} aria-controls="yt-schedule-panel" disabled={busy} onClick={() => switchForm(id)} className={"-mb-px shrink-0 border-b-2 px-4 py-2 text-sm font-medium transition-colors " + (form === id ? "border-primary text-foreground" : "border-transparent text-ink-secondary hover:text-foreground")}>
            {label} ({allItems.filter((item) => item.form === id && matches(item)).length})
          </button>
        ))}
      </div>

      <div id="yt-schedule-panel" role="tabpanel" aria-labelledby={"yt-tab-" + form} className="space-y-6">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([["Pending Approval", counts.PENDING, "PENDING"], ["Approved", counts.APPROVED, "APPROVED"], ["Removed", counts.REMOVED, "REMOVED"]] as const).map(([label, value, key]) => (
          <button key={key} type="button" onClick={() => setFilter(filter === key ? "active" : key)} aria-pressed={filter === key} className={"rounded-xl border p-3 text-left " + (filter === key ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-secondary/50")}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-0.5 text-2xl font-semibold text-foreground">{value}</p>
            <p className="text-xs text-ink-secondary">{filter === key ? "Showing only these. Click to reset" : "Click to filter"}</p>
            {later[key] > 0 ? <p className="text-[11px] text-muted-foreground">+{later[key]} after day {range}</p> : null}
          </button>
        ))}
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Next {range} days</p>
          <p className="mt-0.5 text-2xl font-semibold text-foreground">{visible.filter((i) => i.publishAt).length}</p>
          <p className="text-xs text-ink-secondary">{filter === "active" ? "videos shown (removed hidden)" : "videos shown"}</p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={allSelected} onChange={(event) => setSelected(event.target.checked ? new Set(visibleKeys) : new Set())} className="size-4" /> Select all shown ({visibleKeys.length})</label>
        {selected.size > 0 ? <button type="button" onClick={() => setSelected(new Set())} className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-secondary">Clear</button> : null}
        <label className="ml-auto inline-flex items-center gap-2 text-xs text-ink-secondary">Show
          <select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="rounded-lg border border-border bg-card px-2 py-1 text-xs">
            <option value="active">Pending + Approved</option>
            <option value="PENDING">Pending only</option>
            <option value="APPROVED">Approved only</option>
            <option value="REMOVED">Removed (undo here)</option>
          </select>
        </label>
      </div>

      {selected.size > 0 && canDecide ? (
        <div className="sticky top-14 z-40 flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-card/95 p-3 shadow-lg backdrop-blur md:top-2" role="toolbar" aria-label="Bulk actions">
          <span className="text-sm font-semibold text-foreground">{selectedKeys.length} selected</span>
          <button type="button" disabled={busy || pending} onClick={() => void act(selectedKeys, "approve")} className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"><Check className="size-3.5" aria-hidden /> Approve selected</button>
          <button type="button" disabled={busy || pending} onClick={() => void optimizeMany(selectedKeys)} className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"><Sparkles className="size-3.5" aria-hidden /> Optimize selected</button>
          <button type="button" disabled={busy || pending} onClick={() => setModal({ type: "schedule", keys: selectedKeys })} className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"><CalendarClock className="size-3.5" aria-hidden /> Schedule for later</button>
          <button type="button" disabled={busy || pending} onClick={() => { if (window.confirm("Remove " + selectedKeys.length + " selected video" + (selectedKeys.length === 1 ? "" : "s") + "? Scheduled Sozal posts go back to drafts. You can undo this from the Removed filter.")) void act(selectedKeys, "remove"); }} className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50"><Trash2 className="size-3.5" aria-hidden /> Remove selected</button>
          <button type="button" disabled={busy || pending} onClick={() => void act(selectedKeys, "reset")} className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-secondary disabled:opacity-50"><Undo2 className="size-3.5" aria-hidden /> Back to pending</button>
          <button type="button" onClick={() => setSelected(new Set())} className="ml-auto text-xs font-medium text-ink-secondary hover:underline">Clear</button>
        </div>
      ) : null}

      {form === "long" ? <section aria-label="Daily episode schedule" className="space-y-4">
        <h2 className="text-sm font-semibold text-foreground">Daily episode schedule (next {range} days)</h2>
        {!episodes.ok ? (
          <div role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-4 text-sm text-danger-ink">
            <p className="font-semibold">Couldn&apos;t load the episode schedule feed.</p>
            <p className="mt-1">{episodes.error}</p>
            <p className="mt-1 text-xs">Source: {episodes.feedUrl}. Press Refresh to try again.</p>
          </div>
        ) : (
          <>
            {episodes.warning ? <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{episodes.warning}</p> : null}
            {episodes.note ? <p className="rounded-xl border border-border bg-card p-3 text-xs leading-5 text-ink-secondary">{episodes.note}</p> : null}
            {gaps.length > 0 && feedItems.length > 0 ? <p className="text-xs text-muted-foreground">{gaps.length} day{gaps.length === 1 ? "" : "s"} in this window have no episode{filter === "active" ? " (removed ones don't count)" : ""}.</p> : null}
            {feedItems.length === 0 ? <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">No episodes match this view for the next {range} days.{nextFeed ? " The next one is on " + whenLabel(nextFeed.publishAt) + ": pick 30 days to see it." : ""}</p> : renderGroup(feedItems)}
            <p className="text-xs text-muted-foreground">
              Synced {episodes.fetchedAt ? new Date(episodes.fetchedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }) : "–"} BDT from{" "}
              <a href={episodes.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-primary hover:underline">home.esamay.live <ExternalLink className="size-3" aria-hidden /></a> (read-only, cached 5 minutes).
              {episodes.removedAgenticAi ? " " + episodes.removedAgenticAi + " Agentic AI episodes are excluded from this schedule." : ""}
            </p>
          </>
        )}
      </section> : null}

      <section aria-label="Scheduled in Sozal" className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">{form === "long" ? "Long videos" : "Shorts"} scheduled in Sozal ({postItems.length} in the next {range} days)</h2>
        {widened ? <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-ink-secondary">The selected brand has no YouTube channel, so this shows the brand that does.</p> : null}
        {postItems.length === 0 ? <p className="rounded-xl border border-border bg-card p-4 text-sm text-ink-secondary">No {form === "long" ? "long videos" : "Shorts"} scheduled in Sozal match this view for the next {range} days.</p> : renderGroup(postItems)}
        <p className="text-xs text-muted-foreground">
          Sozal posts also need approval: a YouTube upload is held until its video is Approved (other networks on the same post are not held). Add or edit posts in <Link href="/dashboard" className="font-medium text-primary hover:underline">Publish</Link>; drafts without a date are under <Link href="/dashboard/channel" className="font-medium text-primary hover:underline">My Channel</Link>.
        </p>
      </section>
      </div>

      {modal?.type === "edit" && modalItem ? (
        <Modal title={"Edit: " + modalItem.title} onClose={() => setModal(null)} wide>
          <EditForm
            item={modalItem}
            busy={busy || pending}
            onCancel={() => setModal(null)}
            onSave={(values) => void post({ action: "edit", key: modalItem.key, title: values.title, description: values.description, hashtags: values.hashtags, tags: values.tags, ...(values.thumbnailUrl.startsWith("/") ? {} : { thumbnailUrl: values.thumbnailUrl }), ...(values.publishAt && values.publishAt !== modalItem.publishAtLocal ? { publishAt: values.publishAt } : {}) }, "Saved your changes.")}
          />
        </Modal>
      ) : null}
      {modal?.type === "schedule" ? (
        <Modal title="Schedule for a later date" onClose={() => setModal(null)}>
          <ScheduleForm count={modal.keys.length} busy={busy || pending} onCancel={() => setModal(null)} onApply={(request) => void post({ action: "reschedule", keys: modal.keys, request }, "Rescheduled " + modal.keys.length + " video" + (modal.keys.length === 1 ? "" : "s") + ".")} />
        </Modal>
      ) : null}
      {modal?.type === "preview" && modalItem ? (
        <PreviewItem item={modalItem} onClose={closeModal} />
      ) : null}
    </div>
  );
}
