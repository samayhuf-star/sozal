"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LayoutGrid, List, SlidersHorizontal, Star } from "lucide-react";

import { approveQueuePost, skipQueuePost } from "@/actions/posts";

export interface FeedCard {
  id: string;
  title: string;
  subline: string;
  network: string;
  time: string;
  day: string;
  kind: "pending" | "published" | "failed";
}

export function ActivityFeed({ cards, canEdit, network }: { cards: FeedCard[]; canEdit: boolean; network?: string }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const [filterOpen, setFilterOpen] = useState(false);
  const visible = cards.filter((card) => !hidden.includes(card.id) && (!network || card.network === network));
  const days = [...new Set(visible.map((card) => card.day))];

  function act(id: string, kind: "approve" | "skip") {
    setHidden((current) => [...current, id]);
    startTransition(async () => {
      const result = kind === "approve" ? await approveQueuePost(id) : await skipQueuePost(id);
      if (!result.ok) setHidden((current) => current.filter((item) => item !== id));
      router.refresh();
    });
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-end gap-2">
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
      {filterOpen ? (
        <div className="mb-5 flex flex-wrap gap-2">
          {["All", "Instagram", "LinkedIn", "X", "TikTok", "YouTube", "Facebook"].map((item) => {
            const href = item === "All" ? "/dashboard" : `/dashboard?network=${item}`;
            const on = (network ?? "All") === item;
            return (
              <Link key={item} href={href} className={`rounded-full px-3 py-1 text-sm ${on ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>
                {item}
              </Link>
            );
          })}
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
        {days.map((day) => (
          <section key={day}>
            <h2 className="mb-3 text-sm font-medium tracking-normal text-muted-foreground">{day}</h2>
            <div className="space-y-3">
              {visible.filter((card) => card.day === day).map((card) => (
                <article key={card.id} className="rounded-[18px] bg-background px-4 py-4 shadow-[0_0_0_1px_#1e1d1c0f]">
                  <div className="flex items-start gap-3">
                    <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${card.kind === "failed" ? "bg-[var(--rose-tile)] text-[#ff7a7a]" : "bg-[var(--peach)] text-foreground"}`}>
                      <Star className="size-4" strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link href={`/dashboard/posts/${card.id}`} className="block truncate text-[15px] font-medium">{card.title}</Link>
                          <p className="mt-0.5 text-sm text-muted-foreground">{card.subline}</p>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <span className="rounded-full bg-secondary px-2.5 py-1 text-[13px]">{card.network}</span>
                          <span>{card.time}</span>
                        </div>
                      </div>
                      {canEdit && card.kind !== "published" ? (
                        <div className="mt-3 flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => act(card.id, "skip")}
                            className="h-8 rounded-full px-3 text-sm shadow-[0_0_0_1px_var(--border)]"
                          >
                            {card.kind === "failed" ? "Dismiss" : "Skip"}
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => act(card.id, "approve")}
                            className="h-8 rounded-full bg-primary px-3 text-sm text-primary-foreground"
                          >
                            {card.kind === "failed" ? "Retry" : "Approve"}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
