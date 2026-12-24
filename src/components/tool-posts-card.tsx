"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { createToolPostsBatch } from "@/actions/autopilot";
import { Button } from "@/components/ui/button";

const DAYS = [7, 14, 30];
const field = "w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground";

export function ToolPostsCard({ brand, timezone, minStart, defaultStart, defaultYoutube, geminiReady, running }: {
  brand: string;
  timezone: string;
  minStart: string;
  defaultStart: string;
  defaultYoutube: string;
  geminiReady: boolean;
  running: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [sourceUrl, setSourceUrl] = useState("https://samay.cloud/tools");
  const [youtubeUrl, setYoutubeUrl] = useState(defaultYoutube);
  const [joinUrl, setJoinUrl] = useState("https://www.skool.com/build-with-samay-9654");
  const [startDate, setStartDate] = useState(defaultStart);
  const [time, setTime] = useState("18:11");
  const [days, setDays] = useState(30);
  const [autoSchedule, setAutoSchedule] = useState(true);

  function create() {
    startTransition(async () => {
      const result = await createToolPostsBatch({ sourceUrl, youtubeUrl, joinUrl, startDate, time, days, autoSchedule });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(autoSchedule ? "Started. Posts are scheduled when they are all made." : "Started. Posts appear below as drafts.");
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="tool-posts-title" className="mb-8 space-y-5 rounded-xl border border-border bg-card p-5 shadow-card">
      <div>
        <h2 id="tool-posts-title" className="text-lg font-semibold tracking-[-0.02em]">Tool of the day</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          One post a day about a tool on your site, for {brand}. Gemini writes it, Sozal takes the screenshot and fits the text to each network. It goes to every connected account of this brand that takes pictures.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">Tools page<input type="url" className={field} value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">YouTube channel<input type="url" className={field} value={youtubeUrl} onChange={(event) => setYoutubeUrl(event.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Join link<input type="url" className={field} value={joinUrl} onChange={(event) => setJoinUrl(event.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">First day<input type="date" min={minStart} className={field} value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Time ({timezone})<input type="time" className={field} value={time} onChange={(event) => setTime(event.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Days
          <select className={field} value={days} onChange={(event) => setDays(Number(event.target.value))}>
            {DAYS.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={autoSchedule} onChange={(event) => setAutoSchedule(event.target.checked)} />
        <span>Schedule them as soon as they are made. Turn this off to check the drafts first.</span>
      </label>
      {geminiReady ? null : <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">Add your Gemini keys in Admin &gt; Integrations first.</p>}
      <Button onClick={create} disabled={pending || running || !geminiReady}>
        {running ? "A batch is running" : pending ? "Starting…" : `Create ${days} posts`}
      </Button>
      <p className="text-xs text-muted-foreground">YouTube channel posts and Skool do not accept posts from other apps. Each post has a button to copy the text for them.</p>
    </section>
  );
}
