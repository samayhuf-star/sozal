"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { LayoutGrid, List, SlidersHorizontal } from "lucide-react";

import { approveAllQueuePosts, approveQueuePosts, deletePost, replacePostMedia, skipQueuePosts } from "@/actions/posts";
import { BulkActions, StickyBulkBar, bulkBarButton, bulkBarPrimary, type BulkAccount } from "@/components/bulk-actions";
import { ViewAllBrandsButton } from "@/components/view-all-brands-button";
import { PostRating } from "@/components/post-rating";
import { PostChangeButton } from "@/components/post-change-button";
import { PlatformBadge } from "@/components/platform-badge";
import { PostMediaPreview, type PostMediaItem } from "@/components/post-media-preview";
import { errorMessage, runAction } from "@/lib/action-toast";
import type { QueueSection } from "@/lib/post-queue";

/**
 * pending: dated draft waiting for approval · scheduled: approved, waiting in Sozal ·
 * handed: future post already handed to Post for Me · publishing: due, waiting for the network ·
 * draft: undated draft (needs a date) · published · failed.
 */
export type FeedKind = "pending" | "scheduled" | "handed" | "publishing" | "draft" | "published" | "failed";

const KIND_BADGE: Record<FeedKind, { label: string; className: string }> = {
  pending: { label: "Needs approval", className: "bg-warning-soft text-warning-ink ring-1 ring-warning-border ring-inset" },
  scheduled: { label: "Scheduled", className: "bg-secondary text-ink-secondary ring-1 ring-border ring-inset" },
  handed: { label: "Scheduled · Post for Me", className: "bg-brand-50 text-brand-700 ring-1 ring-brand-300 ring-inset" },
  publishing: { label: "Publishing…", className: "bg-info-soft text-info-ink ring-1 ring-info-border ring-inset" },
  draft: { label: "Draft · needs a date", className: "border border-dashed border-border-strong text-muted-foreground" },
  published: { label: "Published", className: "bg-success-soft text-success-ink ring-1 ring-success-border ring-inset" },
  failed: { label: "Failed", className: "bg-danger-soft text-danger-ink ring-1 ring-danger-border ring-inset" },
};

/** Approve applies to these; drafts without a date can only be skipped or given a date. */
const APPROVABLE: FeedKind[] = ["pending", "scheduled", "failed"];
const SELECTABLE: FeedKind[] = ["pending", "scheduled", "failed", "draft"];

type ErrorValue = string | { code?: string; message: string; hint?: string | null } | null | undefined;
type BulkResult = { ok: boolean; error?: ErrorValue; failed?: { id: string; error?: ErrorValue }[] } | null | undefined;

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
  section: QueueSection;
  /** Part of the post is live or it was handed to Post for Me: it can be dismissed but not deleted. */
  sent?: boolean;
  ownerRating?: number | null;
  /** Someone pressed Approve on this post. */
  approved?: boolean;
  /** Goes to YouTube, where it is held until Samay approves it. */
  youtubeHeld?: boolean;
}

/** What the page shows: upcoming posts split into the ones still waiting and, at the bottom, the approved ones. */
type FeedSection = QueueSection | "approved";
const SECTION_TITLE: Record<FeedSection, string> = { upcoming: "Needs approval", undated: "Undated drafts", past: "Failed / Past", approved: "Approved, waiting to go out" };
const SECTION_ORDER: FeedSection[] = ["upcoming", "undated", "past", "approved"];

/** Approved everywhere it goes: there is nothing left to approve. */
const isDone = (card: FeedCard) => Boolean(card.approved) && !card.youtubeHeld;
const sectionOf = (card: FeedCard): FeedSection => (card.section === "upcoming" && isDone(card) ? "approved" : card.section);
const canApprove = (card: FeedCard) => APPROVABLE.includes(card.kind) && !isDone(card);

/** Only a post the server actually changed counts as done. */
function strict<R>(result: R): R {
  const value = result as unknown as { ok?: boolean; unchanged?: boolean } | null | undefined;
  if (value && value.ok && value.unchanged) return { ok: false, error: "The server did not save that change. Try again." } as unknown as R;
  return result;
}

function persisted(result: unknown): boolean {
  const value = result as { ok?: boolean; unchanged?: boolean } | null | undefined;
  return Boolean(value && value.ok === true && value.unchanged !== true);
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
    if (card.sent) return;
    if (!window.confirm("Delete this post? It has not been sent yet and this can't be undone.")) return;
    setBusy("delete");
    const result = (await runAction<{ ok: boolean }>(() => deletePost(card.id) as Promise<{ ok: boolean }>, {
      loading: "Deleting…",
      success: "Post deleted",
      error: "Could not delete the post",
    })) as { ok: boolean } | undefined;
    setBusy(null);
    if (persisted(result)) router.refresh();
  }

  const chip = "inline-flex h-8 items-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-border-strong hover:bg-muted hover:text-foreground disabled:opacity-50";
  return (
    <div className="mt-3 flex flex-wrap justify-end gap-2">
      <Link href={`/dashboard/compose/${card.id}`} className={chip}>Edit</Link>
      {card.kind === "pending" || card.kind === "scheduled" || card.kind === "draft" ? <PostChangeButton postId={card.id} title={card.title} className={`${chip} gap-1.5`} /> : null}
      <label className={`${chip} cursor-pointer`}>
        {busy === "replace" ? "Uploading…" : "Replace video"}
        <input type="file" className="sr-only" disabled={busy !== null} accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" onChange={(event) => { void replaceFile(event.target.files); event.target.value = ""; }} />
      </label>
      {card.sent ? null : <button type="button" disabled={busy !== null} onClick={remove} className={`${chip} text-destructive hover:border-danger-border hover:bg-danger-soft hover:text-danger-ink`}>Delete</button>}
    </div>
  );
}

export function ActivityFeed({ cards, canEdit, network, empty, accounts = [], brandName, otherBrandUpcoming = 0 }: { brandName?: string; otherBrandUpcoming?: number; cards: FeedCard[]; canEdit: boolean; network?: string; empty?: React.ReactNode; accounts?: BulkAccount[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const [filterOpen, setFilterOpen] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const visible = cards.filter((card) => (!network || card.network === network));
  const sections = SECTION_ORDER.map((key) => ({ key, cards: visible.filter((card) => sectionOf(card) === key) })).filter((section) => section.cards.length > 0);
  const actionable = visible.filter((card) => canEdit && SELECTABLE.includes(card.kind));
  const approvableCount = visible.filter((card) => canEdit && canApprove(card)).length;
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

  function toggleGroup(group: FeedSection) {
    const ids = visible.filter((card) => sectionOf(card) === group && SELECTABLE.includes(card.kind) && canEdit).map((card) => card.id);
    const allOn = ids.length > 0 && ids.every((id) => selected.includes(id));
    setSelected(allOn ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
  }

  function act(rawIds: string[], kind: "approve" | "skip") {
    // Undated drafts can't be approved; leave them out of a bulk approve.
    const ids = kind === "approve" ? rawIds.filter((id) => cards.some((card) => card.id === id && canApprove(card))) : rawIds;
    if (ids.length === 0) {
      if (kind === "approve" && rawIds.length > 0) setBulkError(rawIds.every((id) => cards.some((card) => card.id === id && isDone(card))) ? "Those posts are already approved." : "Drafts without a date can't be approved. Open them and add a date first.");
      return;
    }
    setBulkError(null);
    const many = ids.length > 1;
    startTransition(async () => {
      const result = (await runAction<BulkResult>(() => (kind === "approve" ? approveQueuePosts(ids) : skipQueuePosts(ids)).then(strict) as Promise<BulkResult>, {
        loading: kind === "approve" ? (many ? `Approving ${ids.length} posts…` : "Approving…") : many ? `Dismissing ${ids.length} posts…` : "Dismissing…",
        success: kind === "approve" ? (many ? `${ids.length} posts approved` : "Post approved") : many ? `${ids.length} posts dismissed` : "Post dismissed",
        error: kind === "approve" ? "Couldn't approve" : "Couldn't dismiss",
      })) as BulkResult;
      if (!persisted(result)) {
        setBulkError(bulkErrorOf(result, "Those posts could not be updated."));
      } else {
        setSelected((current) => current.filter((id) => !ids.includes(id)));
      }
      router.refresh();
    });
  }

  function approveAll() {
    setConfirmAll(false);
    setBulkError(null);
    setSelected([]);
    startTransition(async () => {
      const result = (await runAction<BulkResult>(() => approveAllQueuePosts(network) as Promise<BulkResult>, {
        loading: "Approving all posts…",
        success: "All posts approved",
        error: "Couldn't approve every post",
      })) as BulkResult;
      if (!persisted(result)) setBulkError(bulkErrorOf(result, "Those posts could not be approved."));
      router.refresh();
    });
  }

  return (
    <div className="pb-28">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        {canEdit && actionableIds.length > 0 ? (
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 rounded border-input accent-primary"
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
              className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground shadow-[0_1px_2px_rgba(10,37,64,0.12)] transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              Approve all
            </button>
          ) : null}
          <div className="flex rounded-full border border-border bg-secondary p-0.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-sm font-medium shadow-[0_1px_2px_rgba(10,37,64,0.08)]">
              <List className="size-3.5" /> List
            </span>
            <Link href="/dashboard/calendar" className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
              <LayoutGrid className="size-3.5" /> Board
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setFilterOpen((value) => !value)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors ${filterOpen ? "border-brand-300 bg-brand-50 text-brand-700" : "border-border bg-card text-ink-secondary hover:border-border-strong hover:text-foreground"}`}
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
              <Link key={item} href={href} className={`rounded-full border px-3 py-1 text-sm font-medium transition-colors ${on ? "border-brand-300 bg-brand-50 text-brand-700" : "border-border bg-card text-ink-secondary hover:border-border-strong hover:text-foreground"}`}>
                {item}
              </Link>
            );
          })}
        </div>
      ) : null}
      {bulkError ? <p role="alert" className="mb-4 rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger-ink">{bulkError}</p> : null}
      {confirmAll ? (
        <div className="mb-5 rounded-xl border border-brand-300 bg-brand-50 px-5 py-4">
          <p className="text-[15px] font-medium">Approve all posts in this queue?</p>
          <p className="mt-1 text-sm text-muted-foreground">
            This approves every pending post for this brand, for YouTube too{network ? ` on ${network}` : ""}, including any not shown on this page. Scheduled posts keep their date and time. Failed posts whose time has passed are retried now.
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button type="button" className="h-8 rounded-full border border-border bg-card px-3 text-sm font-medium hover:border-border-strong" onClick={() => setConfirmAll(false)}>
              Cancel
            </button>
            <button type="button" disabled={pending} className="h-8 rounded-full bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover" onClick={approveAll}>
              Approve all
            </button>
          </div>
        </div>
      ) : null}
      {cards.length === 0 && empty ? empty : null}
      {visible.length === 0 && (cards.length > 0 || !empty) ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-card px-6 py-14 text-center">
          <p className="text-[22px] font-semibold tracking-[-0.02em]">{network && cards.length > 0 ? `Nothing on ${network}` : "Nothing waiting"}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {network && cards.length > 0 ? "No posts in this queue go to that network. Clear the filter to see everything." : "New posts show up here before they go out."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {network && cards.length > 0 ? (
              <Link href="/dashboard" className="inline-flex h-10 items-center rounded-full border border-border bg-card px-5 text-sm font-medium hover:border-border-strong">
                Clear filter
              </Link>
            ) : null}
            <Link href="/dashboard/compose" className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary-hover">
              Create a post
            </Link>
          </div>
        </div>
      ) : null}
      {brandName && cards.length > 0 && otherBrandUpcoming > 0 && !visible.some((card) => card.section === "upcoming") ? (
        <p className="mb-5 rounded-lg border border-border bg-card px-4 py-3 text-sm text-ink-secondary">
          No upcoming posts for {brandName}. {otherBrandUpcoming} upcoming on other brands.{" "}
          <ViewAllBrandsButton label="Switch to All brands" primary={false} compact />
        </p>
      ) : null}
      <div className="space-y-8">
        {sections.map(({ key: group, cards: dayCards }) => {
          const title = SECTION_TITLE[group];
          const dayIds = dayCards.filter((card) => canEdit && SELECTABLE.includes(card.kind)).map((card) => card.id);
          const dayAll = dayIds.length > 0 && dayIds.every((id) => selected.includes(id));
          const Wrapper = group === "past" ? "details" : "div";
          return (
            <Wrapper key={group} data-section={group} className="group/section">
              {group === "past" ? (
                <summary className="mb-3 cursor-pointer text-sm font-medium tracking-normal text-muted-foreground">
                  {title} ({dayCards.length}) · click to show
                </summary>
              ) : (
                <h2 className="mb-3 flex items-center gap-2 text-sm font-medium tracking-normal text-muted-foreground">
                  {dayIds.length > 0 ? (
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 rounded border-input accent-primary"
                        checked={dayAll}
                        onChange={() => toggleGroup(group)}
                        aria-label={`Select all: ${title}`}
                      />
                      <span>{title} ({dayCards.length})</span>
                    </label>
                  ) : (
                    `${title} (${dayCards.length})`
                  )}
                </h2>
              )}
              <div className="space-y-3">
                {dayCards.map((card) => {
                  const canSelect = canEdit && SELECTABLE.includes(card.kind);
                  const badge = KIND_BADGE[card.kind];
                  const on = selected.includes(card.id);
                  return (
                    <article
                      key={card.id}
                      className={`rounded-xl border bg-card px-4 py-4 transition-[border-color,box-shadow] ${card.kind === "draft" ? "border-dashed border-border-strong" : "border-border shadow-card"} ${on ? "border-primary ring-2 ring-ring/25" : ""}`}
                    >
                      <div className="flex items-start gap-3">
                        {canSelect ? (
                          <input
                            type="checkbox"
                            className="mt-3 size-4 shrink-0 rounded border-input accent-primary"
                            checked={on}
                            onChange={() => toggleOne(card.id)}
                            aria-label={`Select: ${card.title}`}
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="mb-1.5 flex flex-wrap gap-1.5">
                            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>{badge.label}</span>
                            {card.approved ? <span className="inline-flex items-center rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success-ink ring-1 ring-success-border ring-inset">✓ Approved</span> : null}
                            {card.youtubeHeld ? <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${KIND_BADGE.pending.className}`}>YouTube needs approval</span> : null}
                          </div>
                          <Link href={`/dashboard/posts/${card.id}`} className="block text-[15px] leading-snug font-medium text-foreground hover:text-primary-active">{card.title}</Link>
                          <p className="mt-0.5 text-sm text-muted-foreground">{card.subline}</p>
                          <PostMediaPreview media={card.media} />
                          <PostRating postId={card.id} initial={card.ownerRating ?? null} title={card.title} />
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                            {card.destinations.length === 0 ? (
                              <span className="rounded-full border border-border bg-secondary px-2.5 py-1 text-[13px] whitespace-nowrap">{card.network}</span>
                            ) : (
                              card.destinations.map((dest, index) => (
                                <span key={index} className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]">
                                  {dest.platformId ? <PlatformBadge platform={dest.platformId} status={dest.status ?? "PENDING"} /> : <span className="font-medium text-foreground">{dest.platform}</span>}
                                  <span>→ {dest.account}{dest.handle ? ` (${dest.handle})` : ""}</span>
                                </span>
                              ))
                            )}
                            {card.brand ? <span className="rounded-full border border-border px-2.5 py-1 text-[13px] whitespace-nowrap">{card.brand}</span> : null}
                            <span className="whitespace-nowrap tabular-nums">{card.time}</span>
                          </div>
                          {canEdit && MANAGEABLE.includes(card.kind) ? <PostControls card={card} /> : null}
                          {canEdit && card.kind === "draft" ? (
                            <div className="mt-3 flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() => act([card.id], "skip")}
                                className="h-8 rounded-full border border-border bg-card px-3 text-sm font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-foreground"
                              >
                                Dismiss
                              </button>
                              <Link href={`/dashboard/compose/${card.id}`} className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover">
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
                                className="h-8 rounded-full border border-border bg-card px-3 text-sm font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-foreground"
                              >
                                Dismiss
                              </button>
                              {isDone(card) ? null : <button
                                type="button"
                                disabled={pending}
                                onClick={() => act([card.id], "approve")}
                                className="h-8 rounded-full bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
                              >
                                {card.kind === "failed" ? "Approve and retry" : card.approved ? "Approve for YouTube" : "Approve"}
                              </button>}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </Wrapper>
          );
        })}
      </div>
      <StickyBulkBar count={selectedVisible.length} onClear={() => setSelected([])}>
        <BulkActions
          items={selectedVisible.map((id) => ({ id, workspaceId: cards.find((card) => card.id === id)?.workspaceId ?? "" }))}
          accounts={accounts}
          onDone={() => setSelected([])}
        />
        <button type="button" disabled={pending} onClick={() => act(selectedVisible, "skip")} className={bulkBarButton}>
          Dismiss selected
        </button>
        <button type="button" disabled={pending} onClick={() => act(selectedVisible, "approve")} className={bulkBarPrimary}>
          Approve selected
        </button>
      </StickyBulkBar>
    </div>
  );
}
