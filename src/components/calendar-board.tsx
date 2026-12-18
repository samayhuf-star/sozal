"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { useEffect, useState, useTransition } from "react";

import { reschedulePost } from "@/actions/posts";
import { BulkActions, StickyBulkBar, type BulkAccount } from "@/components/bulk-actions";
import { PostChangeButton } from "@/components/post-change-button";
import { PlatformBadges } from "@/components/platform-badge";
import { PostMediaPreview, type PostMediaItem } from "@/components/post-media-preview";
import type { BadgeTarget } from "@/lib/platform-badge";
import { runAction } from "@/lib/action-toast";

/** Visual state of a calendar item. "handed": future post already with Post for Me; "publishing": due, awaiting the network. */
export type ChipTone = "draft" | "scheduled" | "handed" | "publishing" | "published" | "failed";

export const TONES: Record<ChipTone, { label: string; chip: string; badge: string; dot: string }> = {
  draft: { label: "Draft", chip: "bg-card border border-dashed border-border-strong", badge: "border border-dashed border-border-strong text-muted-foreground", dot: "border border-dashed border-muted-foreground" },
  scheduled: { label: "Scheduled", chip: "bg-card border border-border shadow-[0_1px_2px_rgba(10,37,64,0.05)]", badge: "bg-secondary text-ink-secondary", dot: "bg-foreground/70" },
  handed: { label: "Scheduled · Post for Me", chip: "bg-brand-50 border border-brand-300", badge: "bg-brand-100 text-brand-700", dot: "bg-primary" },
  publishing: { label: "Publishing…", chip: "bg-info-soft border border-info-border", badge: "bg-info-soft text-info-ink", dot: "bg-info" },
  published: { label: "Published", chip: "bg-success-soft border border-success-border", badge: "bg-success-soft text-success-ink", dot: "bg-success" },
  failed: { label: "Failed", chip: "bg-danger-soft border border-danger-border", badge: "bg-danger-soft text-danger-ink", dot: "bg-destructive" },
};

export interface CalendarChip {
  id: string;
  title: string;
  time: string;
  status: string;
  tone: ChipTone;
  /** Draft with no date: shown on the day it was created. */
  undated?: boolean;
  draggable: boolean;
  account: string;
  /** Brand name, set on the All brands view. */
  brand?: string;
  media?: PostMediaItem[];
  workspaceId?: string;
  /** One entry per destination account, for the platform badges. */
  targets?: BadgeTarget[];
}

/** Colour key for the calendar. */
export function CalendarLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-muted-foreground" aria-label="Status colours">
      {(Object.keys(TONES) as ChipTone[]).map((tone) => (
        <li key={tone} className="inline-flex items-center gap-1.5">
          <span className={`inline-block size-2.5 rounded-full ${TONES[tone].dot}`} />
          {TONES[tone].label}
        </li>
      ))}
    </ul>
  );
}

function chipLabel(post: CalendarChip) {
  return post.undated ? "Draft · no date" : TONES[post.tone].label;
}

export interface CalendarDay {
  key: string;
  label: string;
  inMonth: boolean;
  posts: CalendarChip[];
}

let suppressClick = false;

/** Posts already sent (or being sent) can't be changed in bulk. */
const LOCKED = ["PUBLISHED", "PUBLISHING", "PARTIAL"];

export function CalendarBoard({ view, days, canEdit = false, accounts = [] }: { view: "month" | "week" | "list"; days: CalendarDay[]; canEdit?: boolean; accounts?: BulkAccount[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [dragEnabled, setDragEnabled] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  // Enable drag only after hydration (dnd-kit ids differ between server and client).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setDragEnabled(true), []);
  const [, startTransition] = useTransition();
  const posts = days.flatMap((day) => day.posts.map((post) => ({ ...post, day: day.key })));

  function onDragStart() {
    suppressClick = true;
  }

  function onDragEnd(event: DragEndEvent) {
    window.setTimeout(() => {
      suppressClick = false;
    }, 80);
    const over = event.over?.id;
    if (!over || typeof over !== "string" || !over.startsWith("day:")) return;
    const day = over.slice(4);
    const postId = String(event.active.id);
    startTransition(async () => {
      await runAction(() => reschedulePost(postId, day), { loading: "Moving post…", success: `Moved to ${day}`, error: "Couldn't move the post" });
      router.refresh();
    });
  }

  if (view === "list") {
    const selectable = posts.filter((post) => canEdit && LOCKED.indexOf(post.status) === -1);
    const picked = selectable.filter((post) => selected.includes(post.id));
    const allPicked = selectable.length > 0 && picked.length === selectable.length;
    return (
      <div className="pb-28">
        {selectable.length > 0 ? (
          <label className="mb-2 inline-flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 rounded border-input accent-primary" checked={allPicked} onChange={() => setSelected(allPicked ? [] : selectable.map((post) => post.id))} />
            Select all visible
          </label>
        ) : null}
        <div className="divide-y divide-divider overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {posts.length === 0 ? <p className="p-8 text-sm text-muted-foreground">No posts in this week. Use Previous / Next to move, or create a post.</p> : null}
          {posts.map((post) => (
            <div key={post.id} className={`flex items-center gap-3 px-4 py-3 text-sm transition-colors ${selected.includes(post.id) ? "bg-brand-50" : "hover:bg-muted"}`}>
              {canEdit ? (
                <input
                  type="checkbox"
                  className="size-4 shrink-0 rounded border-input accent-primary disabled:opacity-30"
                  aria-label={`Select: ${post.title}`}
                  disabled={LOCKED.indexOf(post.status) !== -1}
                  checked={selected.includes(post.id)}
                  onChange={() => setSelected((current) => (current.includes(post.id) ? current.filter((id) => id !== post.id) : [...current, post.id]))}
                />
              ) : null}
              <Link href={`/dashboard/posts/${post.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-3">
                  <PostMediaPreview media={post.media ?? []} compact />
                  <span className="min-w-0">
                    <span className="text-muted-foreground tabular-nums">
                      {post.day} · {post.time}
                      {post.brand ? ` · ${post.brand}` : ""}
                    </span>
                    <span className="mt-1 block truncate font-medium">{post.title}</span>
                    <PlatformBadges targets={post.targets ?? []} className="mt-1" />
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${TONES[post.tone].badge}`}>{chipLabel(post)}</span>
              </Link>
              {canEdit && (post.status === "DRAFT" || post.status === "SCHEDULED") ? <PostChangeButton postId={post.id} title={post.title} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2 text-xs font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-foreground" /> : null}
            </div>
          ))}
        </div>
        <StickyBulkBar count={picked.length} onClear={() => setSelected([])}>
          <BulkActions items={picked.map((post) => ({ id: post.id, workspaceId: post.workspaceId ?? "" }))} accounts={accounts} onDone={() => setSelected([])} />
        </StickyBulkBar>
      </div>
    );
  }

  const gridClass = "grid grid-cols-7 gap-1 md:gap-2";
  if (!dragEnabled) {
    return (
      <div className={gridClass}>
        {days.map((day) => (
          <StaticDay key={day.key} day={day} muted={view === "month" && !day.inMonth} />
        ))}
      </div>
    );
  }

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div className={gridClass}>
        {days.map((day) => (
          <DayCell key={day.key} day={day} muted={view === "month" && !day.inMonth} />
        ))}
      </div>
    </DndContext>
  );
}

function StaticDay({ day, muted }: { day: CalendarDay; muted: boolean }) {
  return (
    <div className={`min-h-16 min-w-0 rounded-lg border border-border bg-card p-1 md:min-h-28 md:rounded-xl md:p-2 ${muted ? "bg-muted opacity-50" : ""}`}>
      <p className="truncate text-[10px] font-medium text-muted-foreground tabular-nums md:text-xs">{day.label}</p>
      <div className="mt-2 space-y-1">
        {day.posts.map((post) => (
          <ChipLink key={post.id} post={post} />
        ))}
      </div>
    </div>
  );
}

function DayCell({ day, muted }: { day: CalendarDay; muted: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day.key}` });
  return (
    <div ref={setNodeRef} className={`min-h-16 min-w-0 overflow-hidden rounded-lg border bg-card p-1 transition-colors md:min-h-28 md:rounded-xl md:p-2 ${muted ? "bg-muted opacity-50" : ""} ${isOver ? "border-primary bg-brand-50 ring-2 ring-ring/30" : "border-border"}`}>
      <p className="truncate text-[10px] font-medium text-muted-foreground tabular-nums md:text-xs">{day.label}</p>
      <div className="mt-2 space-y-1">
        {day.posts.map((post) => (
          <DraggableChip key={post.id} post={post} />
        ))}
      </div>
    </div>
  );
}

function chipTone(post: CalendarChip) {
  return TONES[post.tone].chip;
}

function ChipBody({ post }: { post: CalendarChip }) {
  return (
    <span className="flex items-start gap-1">
      <ChipThumb post={post} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-muted-foreground">
          <span className={`inline-block size-1.5 shrink-0 rounded-full ${TONES[post.tone].dot}`} aria-hidden />
          <span className="truncate">{post.undated ? "no date" : post.time}</span>
        </span>
        <span className="mt-0.5 block truncate font-medium">{post.title}</span>
        <span className={`mt-0.5 hidden max-w-full truncate rounded-full px-1.5 text-[10px] font-medium md:inline-block ${TONES[post.tone].badge}`}>{chipLabel(post)}</span>
        <PlatformBadges targets={post.targets ?? []} className="mt-0.5" />
        {post.brand ? <span className="mt-0.5 block truncate text-[9px] text-muted-foreground md:text-[11px]">{post.brand}</span> : null}
      </span>
    </span>
  );
}

function DraggableChip({ post }: { post: CalendarChip }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: post.id, disabled: !post.draggable });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 20 } : undefined;
  return (
    <Link
      ref={setNodeRef}
      href={`/dashboard/posts/${post.id}`}
      style={style}
      onClick={(event) => {
        if (suppressClick) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      title={`${chipLabel(post)}${post.brand ? ` · ${post.brand}` : ""}: ${post.title}`}
      className={`block overflow-hidden rounded-lg px-1.5 py-1 text-[10px] md:rounded-xl md:px-2 md:text-xs ${chipTone(post)} ${isDragging ? "opacity-70" : ""}`}
      {...listeners}
      {...attributes}
    >
      <ChipBody post={post} />
    </Link>
  );
}

function ChipLink({ post }: { post: CalendarChip }) {
  return (
    <Link
      href={`/dashboard/posts/${post.id}`}
      title={`${chipLabel(post)}${post.brand ? ` · ${post.brand}` : ""}: ${post.title}`}
      className={`block overflow-hidden rounded-lg px-1.5 py-1 text-[10px] md:rounded-xl md:px-2 md:text-xs ${chipTone(post)}`}
    >
      <ChipBody post={post} />
    </Link>
  );
}

function ChipThumb({ post }: { post: CalendarChip }) {
  return <PostMediaPreview media={post.media ?? []} compact className="size-7 md:size-8" />;
}
