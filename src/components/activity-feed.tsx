"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { LayoutGrid, List, SlidersHorizontal, Star } from "lucide-react";

import { approveAllQueuePosts, approveQueuePosts, deletePost, replacePostMedia, skipQueuePosts } from "@/actions/posts";
import { BulkActions, type BulkAccount } from "@/components/bulk-actions";
import { PostChangeButton } from "@/components/post-change-button";
import { PlatformBadge } from "@/components/platform-badge";
import { PostMediaPreview, type PostMediaItem } from "@/components/post-media-preview";
import { errorMessage, runAction } from "@/lib/action-toast";

/**
 * pending: dated draft waiting for approval · scheduled: approved, waiting in Sozal ·
 * handed: future post already handed to Post for Me · publishing: due, waiting for the network ·
 * draft: undated draft (needs a date) · published · failed.
 */
export type FeedKind = "pending" | "scheduled" | "handed" | "publishing" | "draft" | "published" | "failed";

const KIND_BADGE: Record<FeedKind, { label: string; className: string }> = {
  pending: { label: "Needs approval", className: "bg-[var(--peach)] text-foreground" },
  scheduled: { label: "Scheduled", className: "bg-secondary text-foreground" },
  handed: { label: "Scheduled · Post for Me", className: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100" },
  publishing: { label: "Publishing…", className: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" },
  draft: { label: "Draft · needs a date", className: "border border-dashed border-border text-muted-foreground" },
  published: { label: "Published", className: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100" },
  failed: { label: "Failed", className: "bg-[var(--rose-tile)] text-foreground" },
};

/** Approve applies to these; drafts without a date can only be skipped or given a date. */
const APPROVABLE: FeedKind[] = ["pending", "scheduled", "failed"];
const SELECTABLE: FeedKind[] = ["pending", "scheduled", "failed", "draft"];

type ErrorValue = string | { code?: string; message: string; hint?: string | null } | null | undefined;
type BulkResult = { ok: boolean; error?: ErrorValue; failed?: { id: string; error?: ErrorValue }[] } | null | undefined;

function failedIdsOf(result: BulkResult) {
  return Array.isArray(result?.failed) ? result.failed.map((item) => item.id) : [];
}

function bulkErrorOf(result: BulkResult, fallback: string) {
  const first = result?.error ?? result?.failed?.[0]?.error;
  return errorMessage(first, fallback);
}

export interface FeedCard {
  id: string;
  title: string;
  subline: string;
  network: string;
  brand?: string;
  destinations: { platform: string; platformId?: string; status?: string; account: string; handle: string }[];
  time: string;
  day: string;
  kind: FeedKind;
  media: PostMediaItem[];
  workspaceId?: string;
}

const MANAGEABLE: FeedKind[] = ["pending", "scheduled", "draft", "failed"];

/** Edit, replace the video or pictures, and delete controls for a post that has not been sent yet. */
function PostControls({ card }: { card: FeedCard }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function replaceFile(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setBusy("replace");
    try {
      const presign = await fetch("/api/media/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size, workspaceId: card.workspaceId }),
      });
      const created = (await presign.json().catch(() => ({}))) as { assetId?: string; uploadUrl?: string; error?: unknown };
      if (!presign.ok || !created.assetId || !created.uploadUrl) throw new Error(errorMessage(created.error as never, "Upload failed."));
      const put = await fetch(created.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) throw new Error("The file did not upload.");
      const complete = await fetch("/api/media/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assetId: created.assetId }),
      });
      if (!complete.ok) throw new Error("Could not finish the upload.");
      const result = (await runAction<{ ok: boolean }>(() => replacePostMedia(card.id, [created.assetId as string]) as Promise<{ ok: boolean }>, {
        loading: "Replacing the video…",
        success: "Video replaced",
        error: "Could not replace the video",
      })) as { ok: boolean } | undefined;
      if (result?.ok) router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm("Delete this post? It has not been sent yet and this can't be undone.")) return;
    setBusy("delete");
    const result = (await runAction<{ ok: boolean }>(() => deletePost(card.id) as Promise<{ ok: boolean }>, {
      loading: "Deleting…",
      success: "Post deleted",
      error: "Could not delete the post",
    })) as { ok: boolean } | undefined;
    setBusy(null);
    if (result?.ok) router.refresh();
  }

  const chip = "inline-flex h-8 items-center rounded-full px-3 text-sm shadow-[0_0_0_1px_var(--border)] disabled:opacity-50";
  return (
    <div className="mt-3 flex flex-wrap justify-end gap-2">
      <Link href={`/dashboard/compose/${card.id}`} className={chip}>Edit</Link>
      {card.kind === "pending" || card.kind === "scheduled" || card.kind === "draft" ? <PostChangeButton postId={card.id} title={card.title} className={`${chip} gap-1.5`} /> : null}
      <label className={`${chip} cursor-pointer`}>
        {busy === "replace" ? "Uploading…" : "Replace video"}
        <input type="file" className="sr-only" disabled={busy !== null} accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" onChange={(event) => { void replaceFile(event.target.files); event.target.value = ""; }} />
      </label>
      <button type="button" disabled={busy !== null} onClick={remove} className={`${chip} text-[#c0392b]`}>Delete</button>
    </div>
  );
}

export function ActivityFeed({ cards, canEdit, network, empty, accounts = [] }: { cards: FeedCard[]; canEdit: boolean; network?: string; empty?: React.ReactNode; accounts?: BulkAccount[] }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const [filterOpen, setFilterOpen] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const visible = cards.filter((card) => !hidden.includes(card.id) && (!network || card.network === network));
  const days = [...new Set(visible.map((card) => card.day))];
  const actionable = visible.filter((card) => canEdit && SELECTABLE.includes(card.kind));
  const approvableCount = visible.filter((card) => canEdit && APPROVABLE.includes(card.kind)).length;
  const actionableIds = actionable.map((card) => card.id);
  const selectedVisible = selected.filter((id) => actionableIds.includes(id));
  const allSelected = actionableIds.length > 0 && actionableIds.every((id) => selectedVisible.includes(id));
  const networks = useMemo(() => {
    const seen = new Set(cards.map((card) => card.network));
    const preferred = ["Instagram", "LinkedIn", "X", "TikTok", "YouTube", "Facebook", "Pinterest", "Threads", "Bluesky", "Quora"];
    return ["All", ...preferred.filter((item) => seen.has(item)), ...[...seen].filter((item) => !preferred.includes(item)).sort()];
  }, [cards]);

  function toggleOne(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function toggleAll() {
    setSelected(allSelected ? selected.filter((id) => !actionableIds.includes(id)) : [...new Set([...selected, ...actionableIds])]);
  }

  function toggleDay(day: string) {
    const ids = visible.filter((card) => card.day === day && SELECTABLE.includes(card.kind) && canEdit).map((card) => card.id);
    const allOn = ids.length > 0 && ids.every((id) => selected.includes(id));
    setSelected(allOn ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
  }

  function act(rawIds: string[], kind: "approve" | "skip") {
    // Undated drafts can't be approved; leave them out of a bulk approve.
    const ids = kind === "approve" ? rawIds.filter((id) => APPROVABLE.includes(cards.find((card) => card.id === id)?.kind ?? "published")) : rawIds;
    if (ids.length === 0) {
      if (kind === "approve" && rawIds.length > 0) setBulkError("Drafts without a date can't be approved. Open them and add a date first.");
      return;
    }
    setBulkError(null);
    setHidden((current) => [...current, ...ids]);
    setSelected((current) => current.filter((id) => !ids.includes(id)));
    const many = ids.length > 1;
    startTransition(async () => {
      const result = (await runAction<BulkResult>(() => (kind === "approve" ? approveQueuePosts(ids) : skipQueuePosts(ids)) as Promise<BulkResult>, {
        loading: kind === "approve" ? (many ? `Approving ${ids.length} posts…` : "Approving…") : many ? `Skipping ${ids.length} posts…` : "Skipping…",
        success: kind === "approve" ? (many ? `${ids.length} posts approved` : "Post approved") : many ? `${ids.length} posts skipped` : "Post skipped",
        error: kind === "approve" ? "Couldn't approve" : "Couldn't skip",
      })) as BulkResult;
      if (!result || !result.ok) {
        const failedIds = result ? failedIdsOf(result) : ids;
        const restore = failedIds.length ? failedIds : ids;
        setHidden((current) => current.filter((id) => !restore.includes(id)));
        setBulkError(bulkErrorOf(result, "Those posts could not be updated."));
      }
      router.refresh();
    });
  }

  function approveAll() {
    setConfirmAll(false);
    setBulkError(null);
    const ids = visible.filter((card) => canEdit && APPROVABLE.includes(card.kind)).map((card) => card.id);
    setHidden((current) => [...current, ...ids]);
    setSelected([]);
    startTransition(async () => {
      const result = (await runAction<BulkResult>(() => approveAllQueuePosts(network) as Promise<BulkResult>, {
        loading: "Approving all posts…",
        success: "All posts approved",
        error: "Couldn't approve every post",
      })) as BulkResult;
      if (!result || !result.ok) {
        const failedIds = result ? failedIdsOf(result) : ids;
        const restore = failedIds.length ? failedIds : ids;
        setHidden((current) => current.filter((id) => !restore.includes(id)));
        setBulkError(bulkErrorOf(result, "Those posts could not be approved."));
      }
      router.refresh();
    });
  }

  return (
    <div className="pb-24">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        {canEdit && actionableIds.length > 0 ? (
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 rounded border-input accent-foreground"
              checked={allSelected}
              onChange={toggleAll}
            />
            Select all visible
          </label>
        ) : <span />}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canEdit && approvableCount > 0 ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirmAll(true)}
              className="inline-flex h-9 items-center rounded-full bg-primary px-3 text-sm text-primary-foreground"
            >
              Approve all
            </button>
          ) : null}
          <div className="flex rounded-full bg-secondary p-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-background px-3 py-1.5 text-sm font-medium">
              <List className="size-3.5" /> List
            </span>
            <Link href="/dashboard/calendar" className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-muted-foreground">
              <LayoutGrid className="size-3.5" /> Board
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setFilterOpen((value) => !value)}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-secondary px-3 text-sm"
          >
            <SlidersHorizontal className="size-3.5" /> Filter
          </button>
        </div>
      </div>
      {filterOpen ? (
        <div className="mb-5 flex flex-wrap gap-2">
          {networks.map((item) => {
            const href = item === "All" ? "/dashboard" : `/dashboard?network=${encodeURIComponent(item)}`;
            const on = (network ?? "All") === item;
            return (
              <Link key={item} href={href} className={`rounded-full px-3 py-1 text-sm ${on ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>
                {item}
              </Link>
            );
          })}
        </div>
      ) : null}
      {bulkError ? <p className="mb-4 rounded-xl bg-[var(--rose-tile)] px-4 py-3 text-sm">{bulkError}</p> : null}
      {confirmAll ? (
        <div className="mb-5 rounded-[18px] bg-secondary px-5 py-4">
          <p className="text-[15px] font-medium">Approve all posts in this queue?</p>
          <p className="mt-1 text-sm text-muted-foreground">
            This approves every pending post for this brand{network ? ` on ${network}` : ""}, including any not shown on this page. Scheduled posts keep their date and time. Failed posts whose time has passed are retried now.
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button type="button" className="h-8 rounded-full px-3 text-sm shadow-[0_0_0_1px_var(--border)]" onClick={() => setConfirmAll(false)}>
              Cancel
            </button>
            <button type="button" disabled={pending} className="h-8 rounded-full bg-primary px-3 text-sm text-primary-foreground" onClick={approveAll}>
              Approve all
            </button>
          </div>
        </div>
      ) : null}
      {cards.length === 0 && empty ? empty : null}
      {visible.length === 0 && (cards.length > 0 || !empty) ? (
        <div className="rounded-[24px] bg-secondary px-6 py-14 text-center">
          <p className="text-[24px] font-normal tracking-[-0.02em]">{network && cards.length > 0 ? `Nothing on ${network}` : "Nothing waiting"}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {network && cards.length > 0 ? "No posts in this queue go to that network. Clear the filter to see everything." : "New posts show up here before they go out."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {network && cards.length > 0 ? (
              <Link href="/dashboard" className="inline-flex h-10 items-center rounded-full bg-background px-5 text-sm font-medium shadow-[0_0_0_1px_var(--border)]">
                Clear filter
              </Link>
            ) : null}
            <Link href="/dashboard/compose" className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground">
              Create a post
            </Link>
          </div>
        </div>
      ) : null}
      <div className="space-y-8">
        {days.map((day) => {
          const dayCards = visible.filter((card) => card.day === day);
          const dayIds = dayCards.filter((card) => canEdit && SELECTABLE.includes(card.kind)).map((card) => card.id);
          const dayAll = dayIds.length > 0 && dayIds.every((id) => selected.includes(id));
          return (
            <section key={day}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-medium tracking-normal text-muted-foreground">
                {dayIds.length > 0 ? (
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-input accent-foreground"
                      checked={dayAll}
                      onChange={() => toggleDay(day)}
                      aria-label={`Select all posts on ${day}`}
                    />
                    <span>{day}</span>
                  </label>
                ) : (
                  day
                )}
              </h2>
              <div className="space-y-3">
                {dayCards.map((card) => {
                  const canSelect = canEdit && SELECTABLE.includes(card.kind);
                  const badge = KIND_BADGE[card.kind];
                  const on = selected.includes(card.id);
                  return (
                    <article
                      key={card.id}
                      className={`rounded-[18px] bg-background px-4 py-4 ${card.kind === "draft" ? "border border-dashed border-border" : "shadow-[0_0_0_1px_#1e1d1c0f]"} ${on ? "shadow-[0_0_0_2px_var(--foreground)]" : ""}`}
                    >
                      <div className="flex items-start gap-3">
                        {canSelect ? (
                          <input
                            type="checkbox"
                            className="mt-3 size-4 shrink-0 rounded border-input accent-foreground"
                            checked={on}
                            onChange={() => toggleOne(card.id)}
                            aria-label={`Select: ${card.title}`}
                          />
                        ) : null}
                        <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${card.kind === "failed" ? "bg-[var(--rose-tile)] text-[#ff7a7a]" : "bg-[var(--peach)] text-foreground"}`}>
                          <Star className="size-4" strokeWidth={1.75} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <span className={`mb-1 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>{badge.label}</span>
                          <Link href={`/dashboard/posts/${card.id}`} className="block text-[15px] leading-snug font-medium">{card.title}</Link>
                          <p className="mt-0.5 text-sm text-muted-foreground">{card.subline}</p>
                          <PostMediaPreview media={card.media} />
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                            {card.destinations.length === 0 ? (
                              <span className="rounded-full bg-secondary px-2.5 py-1 text-[13px] whitespace-nowrap">{card.network}</span>
                            ) : (
                              card.destinations.map((dest, index) => (
                                <span key={index} className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]">
                                  {dest.platformId ? <PlatformBadge platform={dest.platformId} status={dest.status ?? "PENDING"} /> : <span className="font-medium text-foreground">{dest.platform}</span>}
                                  <span>→ {dest.account}{dest.handle ? ` (${dest.handle})` : ""}</span>
                                </span>
                              ))
                            )}
                            {card.brand ? <span className="rounded-full border border-border px-2.5 py-1 text-[13px] whitespace-nowrap">{card.brand}</span> : null}
                            <span className="whitespace-nowrap">{card.time}</span>
                          </div>
                          {canEdit && MANAGEABLE.includes(card.kind) ? <PostControls card={card} /> : null}
                          {canEdit && card.kind === "draft" ? (
                            <div className="mt-3 flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() => act([card.id], "skip")}
                                className="h-8 rounded-full px-3 text-sm shadow-[0_0_0_1px_var(--border)]"
                              >
                                Skip
                              </button>
                              <Link href={`/dashboard/compose/${card.id}`} className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-sm text-primary-foreground">
                                Add a date
                              </Link>
                            </div>
                          ) : null}
                          {canEdit && APPROVABLE.includes(card.kind) ? (
                            <div className="mt-3 flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() => act([card.id], "skip")}
                                className="h-8 rounded-full px-3 text-sm shadow-[0_0_0_1px_var(--border)]"
                              >
                                {card.kind === "failed" ? "Dismiss" : "Skip"}
                              </button>
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() => act([card.id], "approve")}
                                className="h-8 rounded-full bg-primary px-3 text-sm text-primary-foreground"
                              >
                                {card.kind === "failed" ? "Retry" : "Approve"}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      {selectedVisible.length > 0 ? (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 pointer-events-none">
          <div role="region" aria-label="Bulk actions" className="pointer-events-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-3xl bg-primary px-4 py-2 text-primary-foreground shadow-lg">
            <span className="text-sm font-medium" aria-live="polite">{selectedVisible.length} selected</span>
            <div className="flex flex-wrap gap-2">
              <BulkActions
                items={selectedVisible.map((id) => ({ id, workspaceId: cards.find((card) => card.id === id)?.workspaceId ?? "" }))}
                accounts={accounts}
                onDone={() => setSelected([])}
              />
              <button
                type="button"
                disabled={pending}
                onClick={() => act(selectedVisible, "skip")}
                className="h-8 rounded-full px-3 text-sm shadow-[0_0_0_1px_currentColor]"
              >
                Skip selected
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => act(selectedVisible, "approve")}
                className="h-8 rounded-full bg-background px-3 text-sm text-foreground"
              >
                Approve selected
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
