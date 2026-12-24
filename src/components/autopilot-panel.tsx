"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { createAutopilotBatch, discardAutopilotDrafts, retryAutopilotBatch, scheduleAutopilotDrafts } from "@/actions/autopilot";
import { NetworkMark } from "@/components/network-mark";
import { StatusPill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CAPTION_PROVIDER_LABELS, estimateCents, LOOK_LABELS, type AutopilotKind, type AutopilotLook, type CaptionProvider } from "@/lib/autopilot/types";
import { platformById } from "@/lib/platforms";

type Account = { id: string; platform: string; username: string };

export type BatchView = {
  id: string;
  status: string;
  createdAt: string;
  total: number;
  done: number;
  estCents: number;
  spentCents: number;
  error: string | null;
  log: string[];
  summary: string;
  failedItems: { index: number; error: string }[];
  posts: {
    id: string;
    status: string;
    when: string;
    caption: string;
    thumb: string | null;
    thumbKind: string | null;
    mediaCount: number;
    /** Text for places Sozal cannot post to. */
    pasteText: { youtubePost: string; community: string } | null;
    networks: { platform: string; username: string; caption: string }[];
  }[];
};

const COUNTS = [3, 7, 14, 30, 60];
const PROVIDERS: CaptionProvider[] = ["OLLAMA", "GEMINI"];
const MIXES: { id: string; label: string; kinds: AutopilotKind[] }[] = [
  { id: "mix", label: "Mix of all", kinds: ["CAROUSEL", "GIF", "VIDEO"] },
  { id: "carousel", label: "Carousels", kinds: ["CAROUSEL"] },
  { id: "gif", label: "GIFs", kinds: ["GIF"] },
  { id: "video", label: "Short videos", kinds: ["VIDEO"] },
  { id: "alternate", label: "High-value 30 days (GIF, Reel, GIF… with music)", kinds: ["GIF", "VIDEO"] },
];
const LOOKS: AutopilotLook[] = ["TEMPLATE", "AI_IMAGES", "AI_VIDEO"];
const DEFAULT_TIMES = ["10:00", "14:00", "19:00"];

function money(cents: number) {
  return cents === 0 ? "$0" : `$${(cents / 100).toFixed(2)}`;
}

function Chip({ active, onClick, children, disabled }: { active: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded-full px-4 py-2 text-sm transition ${active ? "bg-brand-50 font-medium text-brand-700 ring-1 ring-brand-300 ring-inset" : "bg-card text-ink-secondary ring-1 ring-border ring-inset hover:text-foreground hover:ring-border-strong"} disabled:opacity-50`}
    >
      {children}
    </button>
  );
}

function CopyText({ label, text }: { label: string; text: string }) {
  return (
    <button
      type="button"
      className="rounded-full px-2 py-1 text-[11px] text-ink-secondary ring-1 ring-border ring-inset hover:text-foreground"
      onClick={() => navigator.clipboard.writeText(text).then(() => toast.success(`${label} text copied.`), () => toast.error("Could not copy the text."))}
    >
      Copy for {label}
    </button>
  );
}

export function AutopilotPanel({
  brand,
  canEdit,
  defaultStart,
  minStart,
  timezone,
  keys,
  accounts,
  batches,
}: {
  brand: string;
  canEdit: boolean;
  defaultStart: string;
  minStart: string;
  timezone: string;
  keys: { gemini: boolean; fal: boolean; ollama: boolean; mock: boolean };
  accounts: Account[];
  batches: BatchView[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [count, setCount] = useState(30);
  const [perDay, setPerDay] = useState(1);
  const [times, setTimes] = useState(DEFAULT_TIMES);
  const [startDate, setStartDate] = useState(defaultStart);
  const [mix, setMix] = useState("mix");
  const [look, setLook] = useState<AutopilotLook>("TEMPLATE");
  const [captionProvider, setCaptionProvider] = useState<CaptionProvider>("OLLAMA");
  const [picked, setPicked] = useState<string[]>(accounts.map((account) => account.id));
  const [notes, setNotes] = useState("");
  const [colors, setColors] = useState({ background: "#101828", accent: "#F97316", text: "#FFFFFF" });
  const [confirm, setConfirm] = useState<BatchView | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const kinds = useMemo<AutopilotKind[]>(() => MIXES.find((item) => item.id === mix)?.kinds ?? ["CAROUSEL"], [mix]);
  const estimate = useMemo(() => estimateCents({ count, kinds, look }, { fal: keys.fal }), [count, kinds, look, keys.fal]);
  const running = batches.some((batch) => ["QUEUED", "PLANNING", "RENDERING"].includes(batch.status));
  const days = Math.ceil(count / perDay);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [running, router]);

  const keyProblem = keys.mock
    ? null
    : captionProvider === "GEMINI" && !keys.gemini
      ? "Add a Gemini API key in Admin > Integrations to use Gemini for captions."
      : captionProvider === "OLLAMA" && !keys.ollama
        ? "The local Ollama model is not reachable right now. Captions stay on this server at no cost once the Ollama model is running."
        : look === "AI_IMAGES" && !keys.gemini
          ? "AI pictures need a Gemini API key in Admin > Integrations. Use free templates to create posts at $0."
          : look === "AI_VIDEO" && !keys.fal && !keys.gemini
            ? "AI video needs a Gemini API key (or a fal.ai key) in Admin > Integrations. Use free templates to create posts at $0."
            : null;

  function validate() {
    const next: Record<string, string> = {};
    if (!startDate || startDate < minStart) next.startDate = "Pick today or a later day.";
    if (picked.length === 0) next.accounts = "Pick at least one account.";
    if (accounts.length === 0) next.accounts = "Connect an account on the Accounts page first.";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function create() {
    if (!validate()) return;
    startTransition(async () => {
      const result = await createAutopilotBatch({ count, startDate, perDay, times: times.slice(0, perDay), kinds, look, accountIds: picked, notes, colors, captionProvider, mode: mix === "alternate" ? "ALTERNATE_30" : undefined });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Started. Posts appear as drafts as they are made.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Content Autopilot</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Sozal writes and designs a run of posts for {brand}, fits the caption and hashtags to each network, and saves them as drafts on your calendar. Nothing goes out until you press Schedule.
        </p>
      </div>

      {canEdit ? (
        <section className="space-y-6 rounded-xl p-5 border border-border bg-card shadow-card">
          <div className="space-y-2">
            <p className="text-sm font-medium">How many posts</p>
            <div className="flex flex-wrap gap-2">
              {COUNTS.map((value) => (
                <Chip key={value} active={count === value} onClick={() => setCount(value)}>{value}</Chip>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Posts a day</p>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3].map((value) => (
                <Chip key={value} active={perDay === value} onClick={() => setPerDay(value)}>{value}</Chip>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 pt-1">
              {Array.from({ length: perDay }, (_, index) => (
                <label key={index} className="flex items-center gap-2 text-sm text-muted-foreground">
                  Post {index + 1}
                  <input
                    type="time"
                    value={times[index]}
                    onChange={(event) => setTimes((current) => current.map((value, i) => (i === index ? event.target.value || value : value)))}
                    className="rounded-lg border border-input bg-card px-2 py-1.5 text-foreground"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Start date</p>
            <input
              type="date"
              min={minStart}
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className={`rounded-lg border bg-card px-3 py-2 text-sm ${errors.startDate ? "border-destructive ring-2 ring-destructive/15" : "border-input"}`}
            />
            <p className="text-xs text-muted-foreground">Runs {days} day{days === 1 ? "" : "s"}, times in {timezone}.</p>
            {errors.startDate ? <p className="text-xs text-destructive">{errors.startDate}</p> : null}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Post types</p>
            <div className="flex flex-wrap gap-2">
              {MIXES.map((item) => (
                <Chip key={item.id} active={mix === item.id} onClick={() => setMix(item.id)}>{item.label}</Chip>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Caption writer</p>
            <div className="flex flex-wrap gap-2">
              {PROVIDERS.map((item) => (
                <Chip key={item} active={captionProvider === item} onClick={() => setCaptionProvider(item)}>{CAPTION_PROVIDER_LABELS[item]}</Chip>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {captionProvider === "OLLAMA"
                ? "Captions are written by the free local Ollama model on the AWS VM. Cost is $0."
                : "Captions are written by Gemini. This is optional and may need a billed Google project."}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Look</p>
            <div className="flex flex-wrap gap-2">
              {LOOKS.map((item) => (
                <Chip key={item} active={look === item} onClick={() => setLook(item)}>{LOOK_LABELS[item]}</Chip>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Estimated AI cost for this run: <span className="font-medium text-foreground">{money(estimate)}</span>
              {look === "TEMPLATE"
                ? captionProvider === "OLLAMA"
                  ? " (free templates and free local captions)"
                  : " (free templates; captions use Gemini)"
                : look === "AI_IMAGES"
                  ? " (one AI picture per post)"
                  : keys.fal
                    ? " (one AI picture per post, plus a 5-second fal.ai clip in each video)"
                    : " (Gemini AI video: Gemini scene visuals per video, rendered as a 9:16 Reel with captions and music, no fal.ai key needed)"}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Brand colours</p>
            <div className="flex flex-wrap gap-4">
              {(["background", "accent", "text"] as const).map((name) => (
                <label key={name} className="flex items-center gap-2 text-sm capitalize text-muted-foreground">
                  <input type="color" value={colors[name]} onChange={(event) => setColors((current) => ({ ...current, [name]: event.target.value }))} className="h-9 w-12 cursor-pointer rounded border border-input bg-card" />
                  {name}
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Post to</p>
            <div className="flex flex-wrap gap-2">
              {accounts.map((account) => {
                const active = picked.includes(account.id);
                return (
                  <button
                    key={account.id}
                    type="button"
                    onClick={() => setPicked((current) => (active ? current.filter((id) => id !== account.id) : [...current, account.id]))}
                    className={`flex items-center gap-2 rounded-full px-3 py-2 text-sm ${active ? "bg-brand-50 text-brand-700 ring-1 ring-brand-300 ring-inset" : "bg-card ring-1 ring-border ring-inset"}`}
                  >
                    <NetworkMark platform={account.platform} size="sm" />
                    {platformById(account.platform)?.label} @{account.username}
                  </button>
                );
              })}
            </div>
            {errors.accounts ? <p className="text-xs text-destructive">{errors.accounts}</p> : null}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">What should the posts be about? <span className="font-normal text-muted-foreground">(optional)</span></p>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              placeholder="What the brand sells, who it is for, offers to mention, topics to avoid."
              className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
            />
          </div>

          {keyProblem ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{keyProblem}</p> : null}
          <Button onClick={create} disabled={pending || running || Boolean(keyProblem)}>
            {running ? "A batch is running" : pending ? "Starting…" : `Create ${count} posts`}
          </Button>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">You have view-only access to this brand.</p>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">Batches</h2>
        {batches.length === 0 ? <p className="text-sm text-muted-foreground">No batches yet.</p> : null}
        {batches.map((batch) => {
          const drafts = batch.posts.filter((post) => post.status === "DRAFT").length;
          const active = ["QUEUED", "PLANNING", "RENDERING"].includes(batch.status);
          return (
            <div key={batch.id} className="space-y-4 rounded-xl p-5 border border-border bg-card shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{batch.summary}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Started {batch.createdAt} · {batch.done}/{batch.total} made · AI cost {money(batch.spentCents)} (estimate {money(batch.estCents)})
                  </p>
                </div>
                <StatusPill status={batch.status} />
              </div>
              {active ? (
                <div className="h-2 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full bg-primary transition-all" style={{ width: `${Math.max(4, Math.round((batch.done / Math.max(1, batch.total)) * 100))}%` }} />
                </div>
              ) : null}
              {batch.error ? <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">{batch.error}</p> : null}
              {batch.failedItems.length ? (
                <ul className="list-disc pl-5 text-xs text-muted-foreground">
                  {batch.failedItems.slice(0, 5).map((item) => (
                    <li key={item.index}>Post {item.index}: {item.error}</li>
                  ))}
                </ul>
              ) : null}
              {active && batch.log.length ? <p className="text-xs text-muted-foreground">{batch.log[batch.log.length - 1]}</p> : null}

              {batch.posts.length ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {batch.posts.map((post) => (
                    <div key={post.id} className="space-y-1">
                    <Link href={`/dashboard/compose/${post.id}`} className="group block space-y-2 rounded-xl p-2 border border-border bg-card shadow-card hover:border-border-strong">
                      <div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-secondary">
                        {post.thumb && post.thumbKind === "IMAGE" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={post.thumb} alt="" className="h-full w-full object-cover" />
                        ) : post.thumb ? (
                          <video src={post.thumb} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                        ) : null}
                        {post.mediaCount > 1 ? <span className="absolute right-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">{post.mediaCount}</span> : null}
                      </div>
                      <p className="text-[11px] text-muted-foreground">{post.when}</p>
                      <div className="flex flex-wrap gap-1">
                        {post.networks.map((network) => (
                          <NetworkMark key={`${network.platform}-${network.username}`} platform={network.platform} size="sm" />
                        ))}
                      </div>
                      <p className="line-clamp-3 text-xs">{post.caption}</p>
                      <StatusPill status={post.status} />
                    </Link>
                    {post.pasteText ? (
                      <div className="flex flex-wrap gap-1">
                        <CopyText label="YouTube post" text={post.pasteText.youtubePost} />
                        <CopyText label="Skool" text={post.pasteText.community} />
                      </div>
                    ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {canEdit && !active ? (
                <div className="flex flex-wrap gap-2">
                  {drafts > 0 ? <Button onClick={() => setConfirm(batch)}>Schedule {drafts} posts</Button> : null}
                  <Button variant="outline" asChild><Link href="/dashboard/upcoming">See next 30 days</Link></Button>
                  {batch.status === "FAILED" || batch.failedItems.length ? (
                    <Button
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          const result = await retryAutopilotBatch(batch.id);
                          if (!result.ok) toast.error(result.error);
                          router.refresh();
                        })
                      }
                    >
                      Retry failed posts
                    </Button>
                  ) : null}
                  {drafts > 0 ? (
                    <Button
                      variant="ghost"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          if (!window.confirm(`Delete the ${drafts} drafts in this batch?`)) return;
                          const result = await discardAutopilotDrafts(batch.id);
                          if (!result.ok) toast.error(result.error);
                          else toast.success(`Deleted ${result.removed} drafts.`);
                          router.refresh();
                        })
                      }
                    >
                      Delete drafts
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </section>

      <Dialog open={Boolean(confirm)} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule these posts?</DialogTitle>
            <DialogDescription>
              {confirm ? `${confirm.posts.filter((post) => post.status === "DRAFT").length} posts will go out publicly at their times on the networks shown. You can still edit or delete any of them before its time.` : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>Not yet</Button>
            <Button
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  if (!confirm) return;
                  const result = await scheduleAutopilotDrafts(confirm.id);
                  setConfirm(null);
                  if (!result.ok) toast.error(result.error);
                  else toast.success(`Scheduled ${result.scheduled} posts.${result.problems.length ? ` ${result.problems.length} need a look.` : ""}`);
                  router.refresh();
                })
              }
            >
              Schedule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
