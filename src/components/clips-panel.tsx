"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { createClipJob, draftFromClip, importClip, loadChannelVideos, refreshClipJob, type ChannelVideoCard } from "@/actions/clips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEFAULT_CLIP_SETTINGS, MAX_SECONDS_OPTIONS, minForMax } from "@/lib/clip-settings";
import { filterVideos, type VideoSort } from "@/lib/youtube/long-form";

type Clip = { index: number; title: string; description: string; startSeconds: number | null; endSeconds: number | null; score: number | null };
type YoutubeAccount = { id: string; displayName: string; username: string };
type Job = { id: string; autoThumbnail: boolean; sourceUrl: string; status: string; logTail: string | null; error: string | null; createdAt: string; clips: Clip[] };

function stamp(seconds: number | null) {
  if (seconds === null) return "";
  const m = Math.floor(seconds / 60);
  return `${m}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function ChannelVideos({ accounts, disabled, onMake }: { accounts: YoutubeAccount[]; disabled: boolean; onMake: (url: string) => void }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [videos, setVideos] = useState<ChannelVideoCard[]>([]);
  const [channelName, setChannelName] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<VideoSort>("newest");
  const [showAll, setShowAll] = useState(false);

  function apply(res: Awaited<ReturnType<typeof loadChannelVideos>> | null) {
    if (!res || !res.ok || !res.connected) { setVideos([]); setState(res && res.ok ? "ready" : "error"); return; }
    setVideos(res.videos);
    setChannelName(res.channelName);
    setAccountId(res.accountId);
    setState("ready");
  }
  function load(id: string, refresh: boolean) {
    setState("loading");
    return loadChannelVideos({ accountId: id || undefined, refresh }).catch(() => null).then(apply);
  }
  useEffect(() => {
    let live = true;
    loadChannelVideos({ accountId: accountId || undefined }).catch(() => null).then((res) => { if (live) apply(res); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = filterVideos(videos, { showAll, query, sort });
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p className="font-medium">{channelName ? `${channelName}: your videos` : "Your YouTube videos"}</p>
        {accounts.length > 1 && (
          <select aria-label="YouTube channel" className="rounded-lg border border-input bg-card px-2 py-1" value={accountId} onChange={(e) => { setAccountId(e.target.value); void load(e.target.value, false); }}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.displayName || a.username}</option>)}
          </select>
        )}
        <Input className="h-8 max-w-[220px]" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search videos" />
        <select aria-label="Sort videos" className="rounded-lg border border-input bg-card px-2 py-1" value={sort} onChange={(e) => setSort(e.target.value as VideoSort)}>
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="views">Most views</option>
        </select>
        <label className="flex items-center gap-2"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show Shorts too</label>
        <Button size="sm" variant="outline" disabled={state === "loading"} onClick={() => void load(accountId, true)}>{state === "loading" ? "Loading…" : "Refresh"}</Button>
      </div>
      {state === "loading" && <p className="text-sm text-muted-foreground">Loading your videos…</p>}
      {state === "error" && <p className="text-sm text-muted-foreground">Could not load your YouTube videos right now. Use Refresh, or paste a link below.</p>}
      {state === "ready" && shown.length === 0 && <p className="text-sm text-muted-foreground">{videos.length ? "No long-form videos match." : "No videos found for this channel yet."}</p>}
      {shown.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((video) => (
            <div key={video.id} className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={video.thumbnail} alt="" loading="lazy" className="aspect-video w-full rounded-lg bg-secondary object-cover" />
              <p className="line-clamp-2 text-sm font-medium">{video.title}</p>
              <p className="text-xs text-muted-foreground">
                {video.views.toLocaleString("en-US")} views{video.postedAt ? ` · ${new Date(video.postedAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}` : ""}
              </p>
              <Button size="sm" className="w-full" disabled={disabled} onClick={() => onMake(video.url)}>Make Shorts (&lt;30s)</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ClipsPanel({ jobs, engineUp, youtubeAccounts = [] }: { jobs: Job[]; engineUp: boolean; youtubeAccounts?: YoutubeAccount[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  const [count, setCount] = useState(5);
  const [maxSeconds, setMaxSeconds] = useState<number>(DEFAULT_CLIP_SETTINGS.maxSeconds);
  const [captions, setCaptions] = useState(DEFAULT_CLIP_SETTINGS.captions);
  const [fastMusic, setFastMusic] = useState(DEFAULT_CLIP_SETTINGS.fastMusic);
  const [hypergraphics, setHypergraphics] = useState(DEFAULT_CLIP_SETTINGS.hypergraphics);
  const [autoThumbnail, setAutoThumbnail] = useState(DEFAULT_CLIP_SETTINGS.autoThumbnail);

  const active = jobs.filter((job) => job.status === "processing" || job.status === "queued");
  useEffect(() => {
    if (!active.length) return;
    const timer = setInterval(async () => {
      for (const job of active) await refreshClipJob(job.id);
      router.refresh();
    }, 8000);
    return () => clearInterval(timer);
  }, [active.map((job) => job.id).join(","), router]); // eslint-disable-line react-hooks/exhaustive-deps

  function submit(link: string = url) {
    start(async () => {
      const res = await createClipJob({ url: link, targetClips: count, minSeconds: minForMax(maxSeconds), maxSeconds, captions, fastMusic, hypergraphics, autoThumbnail });
      if (!res.ok) { toast.error(res.error); return; }
      toast.success("Started. Finding the best moments now.");
      if (link === url) setUrl("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {!engineUp && (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
          The clip engine is offline, so new videos cannot be processed. Start it on the server (ops/clipper/README.md).
        </p>
      )}
      <div className="space-y-3 rounded-xl p-4 border border-border bg-card shadow-card">
        <p className="text-sm font-medium">Short settings</p>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            Clips
            <select className="rounded-lg border border-input bg-card px-2 py-1" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[3, 5, 8, 10, 15].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2">
            Max length
            <select className="rounded-lg border border-input bg-card px-2 py-1" value={maxSeconds} onChange={(e) => setMaxSeconds(Number(e.target.value))}>
              {MAX_SECONDS_OPTIONS.map((n) => <option key={n} value={n}>{n}s</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} /> Burn in captions</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={fastMusic} onChange={(e) => setFastMusic(e.target.checked)} /> Fast music</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={hypergraphics} onChange={(e) => setHypergraphics(e.target.checked)} /> Hypergraphics</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={autoThumbnail} onChange={(e) => setAutoThumbnail(e.target.checked)} /> Auto thumbnail</label>
        </div>
      </div>

      {youtubeAccounts.length > 0 && <ChannelVideos accounts={youtubeAccounts} disabled={pending || !engineUp} onMake={(link) => submit(link)} />}

      <div className="space-y-3 rounded-xl p-4 border border-border bg-card shadow-card">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a YouTube or direct video link" />
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <Button onClick={() => submit()} disabled={pending || !url.trim()}>{pending ? "Starting…" : "Make clips"}</Button>
        </div>
        <p className="text-xs text-muted-foreground">Only use videos you own or have the rights to.</p>
      </div>

      {jobs.length === 0 && <p className="text-sm text-muted-foreground">No clips yet. Pick a video above or paste a link.</p>}

      {jobs.map((job) => (
        <div key={job.id} className="space-y-3 rounded-xl p-4 border border-border bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-[70%] truncate text-sm font-medium">{job.sourceUrl}</p>
            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs">
              {job.status === "completed" ? `${job.clips.length} clips ready` : job.status === "failed" ? "Failed" : "Working…"}
            </span>
          </div>
          {job.status === "failed" && <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{job.error ?? "Something went wrong."}</p>}
          {(job.status === "processing" || job.status === "queued") && job.logTail && (
            <pre className="whitespace-pre-wrap text-xs text-muted-foreground">{job.logTail}</pre>
          )}
          {job.clips.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {job.clips.map((clip) => (
                <div key={clip.index} className="space-y-2">
                  <video className="aspect-[9/16] w-full rounded-xl bg-black object-cover" controls preload="metadata" poster={job.autoThumbnail ? `/api/clips/${job.id}/${clip.index}/thumb` : undefined} src={`/api/clips/${job.id}/${clip.index}`} />
                  <p className="text-sm font-medium">{clip.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {stamp(clip.startSeconds)}{clip.endSeconds !== null ? `–${stamp(clip.endSeconds)}` : ""}{clip.score !== null ? ` · score ${clip.score}` : ""}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={pending}
                      onClick={() => start(async () => {
                        const res = await draftFromClip(job.id, clip.index);
                        if (!res.ok) { toast.error(res.error); return; }
                        router.push(`/dashboard/compose/${res.postId}`);
                      })}
                    >
                      Schedule
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => start(async () => {
                        const res = await importClip(job.id, clip.index);
                        if (!res.ok) { toast.error(res.error); return; }
                        toast.success("Saved to your media library.");
                      })}
                    >
                      Save to library
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
