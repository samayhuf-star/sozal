"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { createClipJob, draftFromClip, importClip, refreshClipJob } from "@/actions/clips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Clip = { index: number; title: string; description: string; startSeconds: number | null; endSeconds: number | null; score: number | null };
type Job = { id: string; sourceUrl: string; status: string; logTail: string | null; error: string | null; createdAt: string; clips: Clip[] };

function stamp(seconds: number | null) {
  if (seconds === null) return "";
  const m = Math.floor(seconds / 60);
  return `${m}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function ClipsPanel({ jobs, engineUp }: { jobs: Job[]; engineUp: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  const [count, setCount] = useState(5);
  const [maxSeconds, setMaxSeconds] = useState(60);
  const [captions, setCaptions] = useState(true);

  const active = jobs.filter((job) => job.status === "processing" || job.status === "queued");
  useEffect(() => {
    if (!active.length) return;
    const timer = setInterval(async () => {
      for (const job of active) await refreshClipJob(job.id);
      router.refresh();
    }, 8000);
    return () => clearInterval(timer);
  }, [active.map((job) => job.id).join(","), router]); // eslint-disable-line react-hooks/exhaustive-deps

  function submit() {
    start(async () => {
      const res = await createClipJob({ url, targetClips: count, minSeconds: Math.min(20, maxSeconds - 5), maxSeconds, captions });
      if (!res.ok) { toast.error(res.error); return; }
      toast.success("Started. Finding the best moments now.");
      setUrl("");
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
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a YouTube or direct video link" />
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
              {[30, 45, 60, 90].map((n) => <option key={n} value={n}>{n}s</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} /> Burn in captions
          </label>
          <Button onClick={submit} disabled={pending || !url.trim()}>{pending ? "Starting…" : "Make clips"}</Button>
        </div>
        <p className="text-xs text-muted-foreground">Only use videos you own or have the rights to.</p>
      </div>

      {jobs.length === 0 && <p className="text-sm text-muted-foreground">No clips yet. Paste a long video above.</p>}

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
                  <video className="aspect-[9/16] w-full rounded-xl bg-black object-cover" controls preload="metadata" src={`/api/clips/${job.id}/${clip.index}`} />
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
