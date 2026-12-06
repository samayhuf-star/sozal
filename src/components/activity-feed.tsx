"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { LayoutGrid, List, SlidersHorizontal, Star } from "lucide-react";

import { approveAllQueuePosts, approveQueuePosts, skipQueuePosts } from "@/actions/posts";
import { PostMediaPreview, type PostMediaItem } from "@/components/post-media-preview";

export interface FeedCard {
  id: string;
  title: string;
  subline: string;
  network: string;
  brand?: string;
  destinations: { platform: string; account: string; handle: string }[];
  time: string;
  day: string;
  kind: "pending" | "published" | "failed";
  media: PostMediaItem[];
}

export function ActivityFeed({ cards, canEdit, network }: { cards: FeedCard[]; canEdit: boolean; network?: string }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const [filterOpen, setFilterOpen] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const visible = cards.filter((card) => !hidden.includes(card.id) && (!network || card.network === network));
  const days = [...new Set(visible.map((card) => card.day))];
  const actionable = visible.filter((card) => canEdit && card.kind !== "published");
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
    const ids = visible.filter((card) => card.day === day && card.kind !== "published" && canEdit).map((card) => card.id);
    const allOn = ids.length > 0 && ids.every((id) => selected.includes(id));
    setSelected(allOn ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
  }

  function act(ids: string[], kind: "approve" | "skip") {
    if (ids.length === 0) return;
    setBulkError(null);
    setHidden((current) => [...current, ...ids]);
    setSelected((current) => current.filter((id) => !ids.includes(id)));
    startTransition(async () => {
      const result = kind === "approve" ? await approveQueuePosts(ids) : await skipQueuePosts(ids);
      if (!result.ok) {
        const failedIds = result.failed.map((item) => item.id);
        setHidden((current) => current.filter((id) => !failedIds.includes(id)));
        setBulkError(result.error ?? result.failed[0]?.error ?? "Those posts could not be updated.");
      }
      router.refresh();
    });
  }

  function approveAll() {
    setConfirmAll(false);
    setBulkError(null);
    const ids = actionableIds;
    setHidden((current) => [...current, ...ids]);
    setSelected([]);
    startTransition(async () => {
      const result = await approveAllQueuePosts(network);
      if (!result.ok) {
        const failedIds = result.failed.map((item) => item.id);
        setHidden((current) => current.filter((id) => !failedIds.includes(id)));
        setBulkError(result.error ?? result.failed[0]?.error ?? "Those posts could not be approved.");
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
            Select all
          </label>
        ) : <span />}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canEdit && actionableIds.length > 0 ? (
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
      {visible.length === 0 ? (
        <div className="rounded-[24px] bg-secondary px-6 py-16 text-center">
          <p className="text-[28px] font-normal tracking-[-0.02em]">Nothing waiting</p>
          <p className="mt-2 text-sm text-muted-foreground">New posts show up here before they go out.</p>
          <Link href="/dashboard/compose" className="mt-6 inline-flex h-[46px] items-center rounded-full bg-primary px-7 text-[15px] font-medium text-primary-foreground">
            Create a post
          </Link>
        </div>
      ) : null}
      <div className="space-y-8">
        {days.map((day) => {
          const dayCards = visible.filter((card) => card.day === day);
          const dayIds = dayCards.filter((card) => canEdit && card.kind !== "published").map((card) => card.id);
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
                  const canSelect = canEdit && card.kind !== "published";
                  const on = selected.includes(card.id);
                  return (
                    <article key={card.id} className={`rounded-[18px] bg-background px-4 py-4 shadow-[0_0_0_1px_#1e1d1c0f] ${on ? "shadow-[0_0_0_2px_var(--foreground)]" : ""}`}>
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
                          <Link href={`/dashboard/posts/${card.id}`} className="block text-[15px] leading-snug font-medium">{card.title}</Link>
                          <p className="mt-0.5 text-sm text-muted-foreground">{card.subline}</p>
                          <PostMediaPreview media={card.media} />
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                            {card.destinations.length === 0 ? (
                              <span className="rounded-full bg-secondary px-2.5 py-1 text-[13px] whitespace-nowrap">{card.network}</span>
                            ) : (
                              card.destinations.map((dest, index) => (
                                <span key={index} className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-[13px] whitespace-nowrap">
                                  <span className="font-medium text-foreground">{dest.platform}</span>
                                  <span>→ {dest.account}{dest.handle ? ` (${dest.handle})` : ""}</span>
                                </span>
                              ))
                            )}
                            {card.brand ? <span className="rounded-full border border-border px-2.5 py-1 text-[13px] whitespace-nowrap">{card.brand}</span> : null}
                            <span className="whitespace-nowrap">{card.time}</span>
                          </div>
                          {canEdit && card.kind !== "published" ? (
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
          <div className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center justify-between gap-3 rounded-full bg-primary px-4 py-2 text-primary-foreground shadow-lg">
            <span className="text-sm font-medium">{selectedVisible.length} selected</span>
            <div className="flex gap-2">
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
