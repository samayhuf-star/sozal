"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { toast } from "sonner";

import { savePost } from "@/actions/posts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/action-toast";
import { isReminderPlatform, platformById } from "@/lib/platforms";
import { TIMEZONES } from "@/lib/time";

/**
 * New posts are kept in localStorage until the server confirms them. When sozal is
 * redeployed while the composer is open, Next.js reloads the page on the next action,
 * which used to wipe the composer with no error and no post (5 Dec Klenzer X post).
 */
const DRAFT_KEY = "sozal:composer-unsent:v1";
const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface UnsentDraft {
  title: string;
  caption: string;
  selected: string[];
  overrides: Record<string, string>;
  links: Record<string, string>;
  media: ComposerMedia[];
  when: string;
  zone: string;
  sending: boolean;
  savedAt: number;
}

function readUnsent(): UnsentDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as UnsentDraft;
    if (!draft || typeof draft.caption !== "string" || Date.now() - (draft.savedAt ?? 0) > DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(DRAFT_KEY);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

function writeUnsent(draft: Omit<UnsentDraft, "savedAt">) {
  try {
    if (!draft.caption.trim() && !draft.title.trim() && draft.media.length === 0) {
      window.localStorage.removeItem(DRAFT_KEY);
      return;
    }
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    // Storage full or blocked: the composer still works, it just cannot restore after a reload.
  }
}

function clearUnsent() {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

export interface ComposerAccount {
  id: string;
  platform: string;
  username: string;
  displayName: string;
}

export interface ComposerMedia {
  id: string;
  url: string;
  kind: "IMAGE" | "VIDEO";
  filename: string;
}

export function Composer({
  post,
  accounts,
  timezone,
}: {
  post?: {
    id: string;
    title: string | null;
    caption: string;
    timezone: string;
    scheduledLocal: string | null;
    accountIds: string[];
    overrides: { accountId: string; caption: string }[];
    links?: { accountId: string; url: string }[];
    media: ComposerMedia[];
  };
  accounts: ComposerAccount[];
  timezone: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(post?.accountIds ?? []);
  const [caption, setCaption] = useState(post?.caption ?? "");
  const [title, setTitle] = useState(post?.title ?? "");
  const [zone, setZone] = useState(post?.timezone ?? timezone);
  const [when, setWhen] = useState(post?.scheduledLocal ?? "");
  const [overrides, setOverrides] = useState<Record<string, string>>(
    Object.fromEntries((post?.overrides ?? []).map((item) => [item.accountId, item.caption])),
  );
  const [links, setLinks] = useState<Record<string, string>>(
    Object.fromEntries((post?.links ?? []).map((item) => [item.accountId, item.url])),
  );
  const [media, setMedia] = useState<ComposerMedia[]>(post?.media ?? []);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const [pendingIntent, setPendingIntent] = useState<"draft" | "schedule" | "now" | null>(null);
  const submitting = useRef(false);
  const [restored, setRestored] = useState<null | "unsent" | "maybe-sent">(null);
  const restoreChecked = useRef(false);

  // Restore an unsent new post after a reload (only for new posts; editing loads from the server).
  useEffect(() => {
    if (post || restoreChecked.current) return;
    restoreChecked.current = true;
    const draft = readUnsent();
    if (!draft) return;
    const known = new Set(accounts.map((account) => account.id));
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from localStorage on mount */
    setTitle(draft.title ?? "");
    setCaption(draft.caption ?? "");
    setSelected((draft.selected ?? []).filter((id) => known.has(id)));
    setOverrides(draft.overrides ?? {});
    setLinks(draft.links ?? {});
    setMedia(draft.media ?? []);
    setWhen(draft.when ?? "");
    if (draft.zone) setZone(draft.zone);
    setRestored(draft.sending ? "maybe-sent" : "unsent");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [post, accounts]);

  // Keep new, unsent posts in localStorage while typing.
  useEffect(() => {
    if (post || !restoreChecked.current) return;
    writeUnsent({ title, caption, selected, overrides, links, media, when, zone, sending: false });
  }, [post, title, caption, selected, overrides, links, media, when, zone]);

  const limits = useMemo(() => {
    return selected
      .map((id) => accounts.find((account) => account.id === id))
      .filter((account): account is ComposerAccount => Boolean(account))
      .map((account) => ({ ...account, limit: platformById(account.platform)?.captionLimit ?? 5000, label: platformById(account.platform)?.label ?? account.platform }));
  }, [selected, accounts]);

  const youtube = limits.some((account) => account.platform === "YOUTUBE");
  const reminders = limits.filter((account) => isReminderPlatform(account.platform));

  async function uploadFiles(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    try {
      const next = [...media];
      for (const file of Array.from(files)) {
        const presign = await fetch("/api/media/presign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size }),
        });
        const created = (await presign.json().catch(() => ({}))) as { assetId?: string; uploadUrl?: string; error?: string | { message: string } };
        if (!presign.ok || !created.assetId || !created.uploadUrl) throw new Error(errorMessage(created.error, "Upload failed."));
        const put = await fetch(created.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
        if (!put.ok) throw new Error("The file did not upload.");
        const complete = await fetch("/api/media/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assetId: created.assetId }),
        });
        const done = (await complete.json().catch(() => ({}))) as { url?: string; error?: string | { message: string } };
        if (!complete.ok || !done.url) throw new Error(errorMessage(done.error, "Could not finish the upload."));
        next.push({
          id: created.assetId,
          url: done.url,
          kind: file.type.startsWith("video/") ? "VIDEO" : "IMAGE",
          filename: file.name,
        });
      }
      const videos = next.filter((item) => item.kind === "VIDEO");
      const images = next.filter((item) => item.kind === "IMAGE");
      setMedia(videos.length ? videos.slice(-1) : images);
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : "Upload failed.";
      setError(message);
      toast.error("Upload failed", { description: message });
    } finally {
      setUploading(false);
    }
  }

  function submit(intent: "draft" | "schedule" | "now") {
    if (submitting.current || pending || uploading) return;
    submitting.current = true;
    setPendingIntent(intent);
    setError(null);
    const toastId = toast.loading(intent === "draft" ? "Saving draft…" : intent === "schedule" ? "Scheduling…" : "Publishing…");
    if (!post && intent !== "draft") {
      writeUnsent({ title, caption, selected, overrides, links, media, when, zone, sending: true });
    }
    startTransition(async () => {
      try {
        const result = await savePost({
          postId: post?.id,
          title,
          caption,
          timezone: zone,
          scheduledLocal: when,
          intent,
          accountIds: selected,
          overrides: Object.entries(overrides)
            .filter(([, value]) => value.trim())
            .map(([accountId, value]) => ({ accountId, caption: value })),
          links: reminders.map((account) => ({ accountId: account.id, url: links[account.id] ?? "" })),
          mediaIds: media.map((item) => item.id),
        });
        if (!result || typeof result !== "object") {
          throw new Error("No response from the server.");
        }
        if (!result.ok) {
          if (!post) writeUnsent({ title, caption, selected, overrides, links, media, when, zone, sending: false });
          const message = errorMessage(result.error, "Could not save the post.");
          setError(message);
          toast.error(message, { id: toastId, description: typeof result.error === "object" ? (result.error.hint ?? undefined) : undefined });
          return;
        }
        clearUnsent();
        setRestored(null);
        toast.success(intent === "draft" ? "Draft saved" : intent === "schedule" ? "Post scheduled" : "Sent to the networks. It shows as Publishing until each one confirms.", { id: toastId });
        router.push(`/dashboard/posts/${result.postId}`);
        router.refresh();
      } catch {
        if (!post) writeUnsent({ title, caption, selected, overrides, links, media, when, zone, sending: true });
        setError("Could not confirm the post was saved. sozal may have just been updated: check Post history before sending again, or reload and retry.");
        toast.error("Could not confirm the post was saved", { id: toastId, description: "Check Post history before sending again." });
      } finally {
        submitting.current = false;
        setPendingIntent(null);
      }
    });
  }

  return (
    <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4 md:space-y-6">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{post ? "Edit post" : "New post"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">One caption, many accounts. Change the words for one network only when you need to.</p>
        </div>
        {accounts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">Connect an account before you can publish. You can still save a draft.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {accounts.map((account) => {
              const on = selected.includes(account.id);
              const platform = platformById(account.platform);
              return (
                <button
                  key={account.id}
                  type="button"
                  onClick={() => setSelected((current) => (on ? current.filter((id) => id !== account.id) : [...current, account.id]))}
                  className={`max-w-full rounded-full px-3 py-1.5 text-left text-sm break-words ${on ? "bg-brand-50 font-medium text-brand-700 ring-1 ring-brand-300 ring-inset" : "bg-card text-ink-secondary ring-1 ring-border ring-inset hover:text-foreground hover:ring-border-strong"}`}
                >
                  {platform?.label} · @{account.username}
                </button>
              );
            })}
          </div>
        )}
        {youtube ? (
          <div className="space-y-2">
            <Label htmlFor="title">YouTube title</Label>
            <Input id="title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} />
          </div>
        ) : null}
        {reminders.length > 0 ? (
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <p className="text-sm">Quora has no posting API. At the scheduled time Sozal emails you the text to post yourself, then you mark it posted here.</p>
            {reminders.map((account) => (
              <div key={account.id} className="space-y-1">
                <Label htmlFor={`link-${account.id}`}>Quora question to answer (optional)</Label>
                <Input
                  id={`link-${account.id}`}
                  type="url"
                  inputMode="url"
                  placeholder="Leave blank to post on your profile or a Space"
                  value={links[account.id] ?? ""}
                  onChange={(event) => setLinks((current) => ({ ...current, [account.id]: event.target.value }))}
                />
              </div>
            ))}
          </div>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor="caption">Caption</Label>
          <Textarea id="caption" rows={4} className="min-h-20" value={caption} onChange={(event) => setCaption(event.target.value)} />
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            {limits.map((account) => (
              <span key={account.id} className={caption.length > account.limit ? "text-destructive" : ""}>
                {account.label} {caption.length}/{account.limit}
              </span>
            ))}
          </div>
        </div>
        {limits.length > 0 ? (
          <div className="space-y-3">
            <p className="text-sm font-medium">Caption overrides</p>
            {limits.map((account) => (
              <div key={account.id} className="space-y-1">
                <Label htmlFor={`override-${account.id}`}>{account.label}</Label>
                <Textarea
                  id={`override-${account.id}`}
                  rows={3}
                  placeholder="Leave blank to use the main caption"
                  value={overrides[account.id] ?? ""}
                  onChange={(event) => setOverrides((current) => ({ ...current, [account.id]: event.target.value }))}
                />
              </div>
            ))}
          </div>
        ) : null}
        <div className="space-y-3">
          <Label htmlFor="media">Images, GIFs, or one video</Label>
          <Input id="media" className="max-w-full overflow-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" multiple onChange={(event) => uploadFiles(event.target.files)} />
          {uploading ? <p className="text-sm text-muted-foreground">Uploading…</p> : null}
          {media.length > 1 ? <p className="text-sm text-muted-foreground">Carousel · {media.length} images</p> : null}
          <div className="flex flex-wrap gap-3">
            {media.map((item) => (
              <div key={item.id} className="w-28">
                {item.kind === "IMAGE" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.url} alt="" className="h-20 w-28 rounded-lg object-cover ring-1 ring-foreground/10" />
                ) : (
                  <div className="grid h-20 w-28 place-items-center rounded-lg bg-muted text-xs">Video</div>
                )}
                <button type="button" className="mt-1 text-xs text-muted-foreground underline" onClick={() => setMedia((current) => current.filter((file) => file.id !== item.id))}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="when">Schedule</Label>
            <Input id="when" className="max-w-full min-w-0" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="zone">Timezone</Label>
            <select id="zone" className="h-11 w-full max-w-full rounded-full border border-input bg-card px-4 text-sm" value={zone} onChange={(event) => setZone(event.target.value)}>
              {TIMEZONES.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>
        </div>
        {restored ? (
          <div className="rounded-lg border border-warning-border bg-warning-soft p-3 text-sm text-warning-ink">
            {restored === "maybe-sent" ? (
              <>
                We restored a post that was being sent when the page reloaded. Check{" "}
                <a className="underline" href="/dashboard/history">Post history</a> first so it is not sent twice.
              </>
            ) : (
              <>We restored your unsent post. It has not been published yet.</>
            )}{" "}
            <button
              type="button"
              className="underline"
              onClick={() => {
                clearUnsent();
                setRestored(null);
                setTitle("");
                setCaption("");
                setSelected([]);
                setOverrides({});
                setLinks({});
                setMedia([]);
                setWhen("");
              }}
            >
              Discard
            </button>
          </div>
        ) : null}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={pending || uploading} onClick={() => submit("draft")}>{pendingIntent === "draft" ? "Saving…" : "Save draft"}</Button>
          <Button type="button" disabled={pending || uploading} onClick={() => submit("schedule")}>{pendingIntent === "schedule" ? "Scheduling…" : "Schedule"}</Button>
          <Button type="button" variant="outline" disabled={pending || uploading} onClick={() => submit("now")}>{pendingIntent === "now" ? "Publishing…" : "Publish"}</Button>
        </div>
      </div>
      <aside className="h-fit rounded-xl border border-border bg-card p-5 shadow-card">
        <p className="text-xs text-muted-foreground">Preview</p>
        <p className="mt-3 whitespace-pre-wrap text-sm">{caption || "The caption shows up here."}</p>
        {media[0]?.kind === "IMAGE" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={media[0].url} alt="" className="mt-4 aspect-square w-full rounded-lg object-cover" />
        ) : null}
        {media.length > 1 ? <p className="mt-2 text-xs text-muted-foreground">{media.length} images in the carousel</p> : null}
      </aside>
    </div>
  );
}
