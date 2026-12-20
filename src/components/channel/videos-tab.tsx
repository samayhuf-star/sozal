"use client";

import { Copy, Download, ExternalLink, LayoutGrid, List, Search, Sparkles, X } from "lucide-react";
import { useMemo, useState } from "react";

import { fmt, fmtDate, type ChannelData } from "@/components/channel/types";
import { PreviewButton, PreviewThumb, VideoPreviewModal } from "@/components/channel/video-preview-modal";
import {
  countBy,
  EMPTY_FILTERS,
  filterVideos,
  sortVideos,
  videosToCsv,
  type ChannelVideo,
  type VideoFilters,
  type VideoSort,
} from "@/lib/youtube/channel-core";

const PRESETS: Array<{ label: string; apply: (f: VideoFilters) => VideoFilters }> = [
  { label: "< 50", apply: (f) => ({ ...f, viewsLt: 50, viewsGt: null }) },
  { label: "< 100", apply: (f) => ({ ...f, viewsLt: 100, viewsGt: null }) },
  { label: "> 500", apply: (f) => ({ ...f, viewsGt: 500, viewsLt: null }) },
  { label: "> 1,000", apply: (f) => ({ ...f, viewsGt: 1000, viewsLt: null }) },
  { label: "Clear", apply: (f) => ({ ...f, viewsGt: null, viewsLt: null }) },
];

const VIS_BADGE: Record<string, string> = {
  public: "border-emerald-200 bg-emerald-50 text-emerald-700",
  unlisted: "border-amber-200 bg-amber-50 text-amber-700",
  private: "border-border bg-secondary text-ink-secondary",
  unknown: "border-border bg-secondary text-muted-foreground",
};

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-ink-secondary hover:bg-secondary"}`}>
      {children}
    </button>
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function Badges({ video }: { video: ChannelVideo }) {
  return (
    <span className="flex flex-wrap gap-1">
      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${VIS_BADGE[video.visibility]}`}>{video.visibility === "unknown" ? "Unchecked" : video.visibility}</span>
      {video.isShort ? <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">Short</span> : null}
    </span>
  );
}

function Links({ video, onPreview }: { video: ChannelVideo; onPreview: (video: ChannelVideo) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-3 text-xs font-medium text-primary">
      <PreviewButton video={video} onPreview={onPreview} />
      <a href={video.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">Watch <ExternalLink className="size-3" aria-hidden /></a>
      {video.studioUrl ? <a href={video.studioUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">Studio <ExternalLink className="size-3" aria-hidden /></a> : null}
    </span>
  );
}

export function VideosTab({
  data,
  selected,
  setSelected,
  onAnalyze,
}: {
  data: ChannelData;
  selected: Set<string>;
  setSelected: (next: Set<string>) => void;
  onAnalyze: () => void;
}) {
  const [filters, setFilters] = useState<VideoFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<VideoSort>("date-desc");
  const [view, setView] = useState<"table" | "grid">("table");
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<ChannelVideo | null>(null);

  const counts = useMemo(() => countBy(data.videos), [data.videos]);
  const visible = useMemo(() => sortVideos(filterVideos(data.videos, filters), sort), [data.videos, filters, sort]);
  const allVisibleSelected = visible.length > 0 && visible.every((video) => selected.has(video.id));
  const chosen = data.videos.filter((video) => selected.has(video.id));

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const toggleAll = () => {
    const next = new Set(selected);
    if (allVisibleSelected) visible.forEach((video) => next.delete(video.id));
    else visible.forEach((video) => next.add(video.id));
    setSelected(next);
  };
  const numberInput = (key: "viewsLt" | "viewsGt", label: string) => (
    <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
      {label}
      <input
        type="number"
        min={0}
        inputMode="numeric"
        value={filters[key] ?? ""}
        onChange={(event) => setFilters({ ...filters, [key]: event.target.value === "" ? null : Math.max(0, Number(event.target.value)) })}
        className="h-8 w-24 rounded-lg border border-border bg-card px-2 text-sm text-foreground"
      />
    </label>
  );
  const copyUrls = async () => {
    try {
      await navigator.clipboard.writeText(chosen.map((video) => video.url).join("\n"));
      setNotice(`Copied ${chosen.length} URL${chosen.length === 1 ? "" : "s"}.`);
    } catch {
      setNotice("Could not copy. Your browser blocked clipboard access.");
    }
    setTimeout(() => setNotice(null), 3000);
  };

  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-xl border border-border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
            <input type="search" value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder="Search by title" aria-label="Search videos by title" className="h-9 w-full rounded-lg border border-border bg-card pr-3 pl-8 text-sm text-foreground" />
          </div>
          <select value={sort} onChange={(event) => setSort(event.target.value as VideoSort)} aria-label="Sort videos" className="h-9 rounded-lg border border-border bg-card px-2 text-sm text-foreground">
            <option value="views-desc">Views: high to low</option>
            <option value="views-asc">Views: low to high</option>
            <option value="date-desc">Date: newest</option>
            <option value="date-asc">Date: oldest</option>
            <option value="likes-desc">Likes</option>
            <option value="comments-desc">Comments</option>
          </select>
          <div className="flex overflow-hidden rounded-lg border border-border" role="group" aria-label="Layout">
            <button type="button" onClick={() => setView("table")} aria-pressed={view === "table"} aria-label="Table view" className={`grid size-9 place-items-center ${view === "table" ? "bg-secondary text-foreground" : "bg-card text-muted-foreground"}`}><List className="size-4" /></button>
            <button type="button" onClick={() => setView("grid")} aria-pressed={view === "grid"} aria-label="Grid view" className={`grid size-9 place-items-center ${view === "grid" ? "bg-secondary text-foreground" : "bg-card text-muted-foreground"}`}><LayoutGrid className="size-4" /></button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "public", "unlisted", "private"] as const).map((key) => (
            <Pill key={key} active={filters.visibility === key} onClick={() => setFilters({ ...filters, visibility: key })}>
              <span className="capitalize">{key}</span> ({counts[key]})
            </Pill>
          ))}
          <span className="mx-1 h-4 w-px bg-border" />
          <Pill active={filters.type === "all"} onClick={() => setFilters({ ...filters, type: "all" })}>All types ({counts.all})</Pill>
          <Pill active={filters.type === "video"} onClick={() => setFilters({ ...filters, type: "video" })}>Videos ({counts.videos})</Pill>
          <Pill active={filters.type === "short"} onClick={() => setFilters({ ...filters, type: "short" })}>Shorts ({counts.shorts})</Pill>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {numberInput("viewsLt", "Views <")}
          {numberInput("viewsGt", "Views >")}
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => (
              <button key={preset.label} type="button" onClick={() => setFilters(preset.apply(filters))} className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-secondary">{preset.label}</button>
            ))}
          </div>
        </div>
      </div>

      {selected.size > 0 ? (
        <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-card p-3 shadow-md md:top-2" role="toolbar" aria-label="Bulk actions">
          <span className="mr-auto text-sm font-medium text-foreground">{selected.size} selected</span>
          <button type="button" onClick={() => download(`youtube-videos-${new Date().toISOString().slice(0, 10)}.csv`, videosToCsv(chosen))} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"><Download className="size-3.5" aria-hidden />Export CSV</button>
          <button type="button" onClick={copyUrls} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"><Copy className="size-3.5" aria-hidden />Copy URLs</button>
          <button type="button" onClick={onAnalyze} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover"><Sparkles className="size-3.5" aria-hidden />Analyze with AI</button>
          {data.kind === "public" ? null : <a href={data.studioUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"><ExternalLink className="size-3.5" aria-hidden />Open YouTube Studio</a>}
          <button type="button" onClick={() => setSelected(new Set())} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-secondary"><X className="size-3.5" aria-hidden />Clear</button>
          {notice ? <span role="status" className="w-full text-xs text-ink-secondary">{notice}</span> : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between text-xs text-ink-secondary">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} disabled={visible.length === 0} className="size-4 accent-[#FF5A1F]" />
          Select all filtered ({visible.length})
        </label>
        <span>Showing {fmt(visible.length)} of {fmt(data.videos.length)}</span>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-ink-secondary">No videos match these filters.</p>
      ) : view === "table" ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border bg-secondary/60 text-xs text-ink-secondary">
              <tr>
                <th className="w-10 p-3" />
                <th className="p-3 font-medium">Video</th>
                <th className="p-3 text-right font-medium">Views</th>
                <th className="p-3 text-right font-medium">Likes</th>
                <th className="p-3 text-right font-medium">Comments</th>
                <th className="p-3 font-medium">Published</th>
                <th className="p-3 font-medium">Links</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map((video) => (
                <tr key={video.id} className={selected.has(video.id) ? "bg-primary/5" : undefined}>
                  <td className="p-3"><input type="checkbox" checked={selected.has(video.id)} onChange={() => toggle(video.id)} aria-label={`Select ${video.title}`} className="size-4 accent-[#FF5A1F]" /></td>
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      <PreviewThumb video={video} onPreview={setPreview} className="aspect-video w-28 rounded-md" />
                      <div className="min-w-0 space-y-1">
                        <p className="line-clamp-2 font-medium text-foreground">{video.title}</p>
                        <Badges video={video} />
                      </div>
                    </div>
                  </td>
                  <td className="p-3 text-right tabular-nums">{fmt(video.views)}</td>
                  <td className="p-3 text-right tabular-nums">{fmt(video.likes)}</td>
                  <td className="p-3 text-right tabular-nums">{fmt(video.comments)}</td>
                  <td className="p-3 whitespace-nowrap text-ink-secondary">{fmtDate(video.postedAt)}</td>
                  <td className="p-3"><Links video={video} onPreview={setPreview} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((video) => (
            <div key={video.id} className={`overflow-hidden rounded-xl border bg-card shadow-sm ${selected.has(video.id) ? "border-primary" : "border-border"}`}>
              <div className="relative aspect-video bg-secondary">
                <PreviewThumb video={video} onPreview={setPreview} className="size-full" />
                <input type="checkbox" checked={selected.has(video.id)} onChange={() => toggle(video.id)} aria-label={`Select ${video.title}`} className="absolute top-2 left-2 z-10 size-4 accent-[#FF5A1F]" />
              </div>
              <div className="space-y-2 p-3">
                <p className="line-clamp-2 text-sm font-medium text-foreground">{video.title}</p>
                <Badges video={video} />
                <p className="text-xs text-ink-secondary">{fmt(video.views)} views · {fmt(video.likes)} likes · {fmt(video.comments)} comments</p>
                <p className="text-xs text-muted-foreground">{fmtDate(video.postedAt)}</p>
                <Links video={video} onPreview={setPreview} />
              </div>
            </div>
          ))}
        </div>
      )}
      {preview ? <VideoPreviewModal key={preview.id} video={preview} onClose={() => setPreview(null)} /> : null}
      {!data.feedComplete ? <p className="text-xs text-muted-foreground">Only the first 20 pages of the feed were read, so the list may be incomplete.</p> : null}
    </div>
  );
}
