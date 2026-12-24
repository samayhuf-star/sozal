"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { XIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";

import { reschedulePost } from "@/actions/posts";
import { BulkActions, StickyBulkBar, type BulkAccount } from "@/components/bulk-actions";
import { PostChangeButton } from "@/components/post-change-button";
import { PlatformBadges } from "@/components/platform-badge";
import { PostMediaPreview, type PostMediaItem } from "@/components/post-media-preview";
import type { BadgeTarget } from "@/lib/platform-badge";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { runAction } from "@/lib/action-toast";
import { formatDayHeading, moreLabel, postCountLabel, responsiveDaySplit } from "@/lib/calendar-overflow";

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
function setSuppressClick(value: boolean) {
  suppressClick = value;
}

/** Draggable id prefix for items in the overflow popover/sheet (the same post can also be a chip in its cell). */
const OVERFLOW_PREFIX = "ov:";

/** Posts already sent (or being sent) can't be changed in bulk. */
const LOCKED = ["PUBLISHED", "PUBLISHING", "PARTIAL"];

export function CalendarBoard({ view, days, canEdit = false, accounts = [] }: { view: "month" | "week" | "list"; days: CalendarDay[]; canEdit?: boolean; accounts?: BulkAccount[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [dragEnabled, setDragEnabled] = useState(false);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [ghost, setGhost] = useState<CalendarChip | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  // Enable drag only after hydration (dnd-kit ids differ between server and client).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setDragEnabled(true), []);
  const [, startTransition] = useTransition();
  const posts = days.flatMap((day) => day.posts.map((post) => ({ ...post, day: day.key })));

  function onDragStart(event: DragStartEvent) {
    setSuppressClick(true);
    // Close the day popover/sheet so the day cells underneath become drop targets.
    setOpenDay(null);
    const id = String(event.active.id);
    setGhost(id.startsWith(OVERFLOW_PREFIX) ? (posts.find((post) => post.id === id.slice(OVERFLOW_PREFIX.length)) ?? null) : null);
  }

  function onDragEnd(event: DragEndEvent) {
    setGhost(null);
    window.setTimeout(() => {
      setSuppressClick(false);
    }, 80);
    const over = event.over?.id;
    if (!over || typeof over !== "string" || !over.startsWith("day:")) return;
    const day = over.slice(4);
    const postId = String(event.active.id).replace(OVERFLOW_PREFIX, "");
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
                  <PostMediaPreview media={post.media ?? []} compact title={post.title} />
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
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setGhost(null)}>
      <div className={gridClass}>
        {days.map((day) => (
          <DayCell key={day.key} day={day} muted={view === "month" && !day.inMonth} open={openDay === day.key} onOpenChange={(next) => setOpenDay(next ? day.key : null)} />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>{ghost ? <FullChip post={ghost} className="w-64 shadow-float" /> : null}</DragOverlay>
    </DndContext>
  );
}

/** Fixed height so busy days never stretch the grid. Shared by StaticDay and DayCell so SSR and hydrated markup match. */
function dayCellClass(muted: boolean, over: boolean) {
  return `flex h-[92px] min-w-0 flex-col overflow-hidden rounded-lg border bg-card p-0.5 transition-colors md:h-[124px] md:rounded-xl md:p-1.5 ${muted ? "bg-muted opacity-50" : ""} ${over ? "border-primary bg-brand-50 ring-2 ring-ring/30" : "border-border"}`;
}

function DayLabel({ day }: { day: CalendarDay }) {
  return <p className="truncate text-[10px] font-medium leading-3.5 text-muted-foreground tabular-nums md:text-xs">{day.label}</p>;
}

/** Up to 3 compact chips (the 3rd is hidden below md with CSS) plus the "+N more" buttons. Identical on server and client. */
function DayChips({ day, renderChip, more }: { day: CalendarDay; renderChip: (post: CalendarChip, className: string) => React.ReactNode; more: React.ReactNode }) {
  const split = responsiveDaySplit(day.posts);
  return (
    <div className="mt-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden">
      {split.chips.map((post, index) => renderChip(post, index >= split.mobileVisible ? "hidden md:flex" : "flex"))}
      {more}
    </div>
  );
}

function StaticDay({ day, muted }: { day: CalendarDay; muted: boolean }) {
  return (
    <div className={dayCellClass(muted, false)}>
      <DayLabel day={day} />
      <DayChips day={day} renderChip={(post, className) => <ChipLink key={post.id} post={post} className={className} />} more={<MoreButtons day={day} open={false} />} />
    </div>
  );
}

function DayCell({ day, muted, open, onOpenChange }: { day: CalendarDay; muted: boolean; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day.key}` });
  return (
    <div ref={setNodeRef} className={dayCellClass(muted, isOver)}>
      <DayLabel day={day} />
      <DayChips day={day} renderChip={(post, className) => <DraggableChip key={post.id} post={post} className={className} />} more={<DayOverflow day={day} open={open} onOpenChange={onOpenChange} />} />
    </div>
  );
}

const MORE_BUTTON = "h-4 shrink-0 items-center rounded-md px-1 text-left text-[10px] font-semibold leading-none text-[#FF5A1F] hover:bg-brand-50 hover:underline focus-visible:outline-2 focus-visible:outline-[#FF5A1F] md:h-[18px] md:text-[11px]";

/** "+N" (mobile) and "+N more" (desktop) buttons. Both variants are always in the markup; CSS picks one. */
function MoreButtons({ day, open, onClick }: { day: CalendarDay; open: boolean; onClick?: () => void }) {
  const split = responsiveDaySplit(day.posts);
  const heading = formatDayHeading(day.key);
  const props = (hidden: number) => ({
    type: "button" as const,
    "aria-label": moreLabel(hidden, heading),
    title: moreLabel(hidden, heading),
    "aria-haspopup": "dialog" as const,
    "aria-expanded": open,
    "data-more-trigger": "",
    onClick,
  });
  return (
    <>
      {split.mobileHidden > 0 ? (
        <button {...props(split.mobileHidden)} className={`${MORE_BUTTON} inline-flex md:hidden`}>
          +{split.mobileHidden}
        </button>
      ) : null}
      {split.desktopHidden > 0 ? (
        <button {...props(split.desktopHidden)} className={`${MORE_BUTTON} hidden md:inline-flex`}>
          +{split.desktopHidden} more
        </button>
      ) : null}
    </>
  );
}

const DESKTOP_QUERY = "(min-width: 768px)";
function useIsDesktop() {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(DESKTOP_QUERY);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
}

function OverflowList({ day, onClose }: { day: CalendarDay; onClose: () => void }) {
  return (
    <div className="space-y-1.5">
      {day.posts.map((post) => (
        <OverflowItem key={post.id} post={post} onNavigate={onClose} />
      ))}
    </div>
  );
}

/** All of a day's posts in a Popover (>= 768px) or bottom Sheet (< 768px). Rendered inside the DndContext (portals keep React context). */
function DayOverflow({ day, open, onOpenChange }: { day: CalendarDay; open: boolean; onOpenChange: (open: boolean) => void }) {
  const isDesktop = useIsDesktop();
  const heading = `${formatDayHeading(day.key)} · ${postCountLabel(day.posts.length)}`;
  const close = () => onOpenChange(false);
  const buttons = <MoreButtons day={day} open={open} onClick={() => onOpenChange(!open)} />;
  const closeButton = (
    <button type="button" onClick={close} aria-label="Close" className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
      <XIcon className="size-4" />
    </button>
  );

  if (isDesktop) {
    return (
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverAnchor asChild>
          <div className="inline-flex max-w-full self-start">{buttons}</div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          collisionPadding={12}
          aria-label={heading}
          className="max-h-[min(60vh,var(--radix-popover-content-available-height))] w-80 gap-0 overflow-hidden p-0"
          onInteractOutside={(event) => {
            if ((event.target as HTMLElement | null)?.closest("[data-more-trigger]")) event.preventDefault();
          }}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
            <p className="truncate text-sm font-semibold text-foreground">{heading}</p>
            {closeButton}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <OverflowList day={day} onClose={close} />
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <>
      {buttons}
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" showCloseButton={false} className="max-h-[80vh] gap-0 rounded-t-xl p-0">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <SheetTitle className="truncate">{heading}</SheetTitle>
            {closeButton}
          </div>
          <SheetDescription className="sr-only">Every post scheduled on this day.</SheetDescription>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <OverflowList day={day} onClose={close} />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function chipTone(post: CalendarChip) {
  return TONES[post.tone].chip;
}

function chipTitle(post: CalendarChip) {
  return `${chipLabel(post)}${post.brand ? ` · ${post.brand}` : ""}: ${post.title}`;
}

/** Single-line cell chip: tone dot + time + truncated title. Phone cells (about 45px) only fit the time; the chip colour carries the status. */
function CompactChipBody({ post }: { post: CalendarChip }) {
  return (
    <>
      <span className={`hidden size-1.5 shrink-0 rounded-full md:inline-block ${TONES[post.tone].dot}`} aria-hidden />
      <span className="shrink-0 text-ink-secondary tabular-nums md:text-muted-foreground">
        {post.undated ? (
          <>
            <span className="md:hidden">draft</span>
            <span className="hidden md:inline">no date</span>
          </>
        ) : (
          post.time
        )}
      </span>
      <span className="sr-only min-w-0 flex-1 truncate font-medium md:not-sr-only md:truncate">{post.title}</span>
    </>
  );
}

const COMPACT_CHIP = "h-[18px] min-w-0 items-center justify-center gap-1 overflow-hidden rounded-md text-[10px] leading-none tracking-tight md:h-[22px] md:justify-start md:px-1.5 md:text-[11px] md:tracking-normal";

/** Full chip (thumbnail, time, title, status, platforms, brand) for the overflow list and drag preview. */
function FullBody({ post }: { post: CalendarChip }) {
  return (
    <span className="flex items-start gap-2">
      <PostMediaPreview media={post.media ?? []} compact className="size-9" title={post.title} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-muted-foreground">
          <span className={`inline-block size-1.5 shrink-0 rounded-full ${TONES[post.tone].dot}`} aria-hidden />
          <span className="truncate">{post.undated ? "no date" : post.time}</span>
        </span>
        <span className="mt-0.5 block truncate font-medium">{post.title}</span>
        <span className={`mt-0.5 inline-block max-w-full truncate rounded-full px-1.5 text-[10px] font-medium ${TONES[post.tone].badge}`}>{chipLabel(post)}</span>
        <PlatformBadges targets={post.targets ?? []} className="mt-0.5" />
        {post.brand ? <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{post.brand}</span> : null}
      </span>
    </span>
  );
}

function FullChip({ post, className = "" }: { post: CalendarChip; className?: string }) {
  return (
    <div className={`block overflow-hidden rounded-xl px-2 py-1.5 text-xs ${chipTone(post)} ${className}`}>
      <FullBody post={post} />
    </div>
  );
}

function clickGuard(event: React.MouseEvent) {
  if (suppressClick) {
    event.preventDefault();
    event.stopPropagation();
  }
}

function DraggableChip({ post, className }: { post: CalendarChip; className: string }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: post.id, disabled: !post.draggable });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 20 } : undefined;
  return (
    <Link ref={setNodeRef} href={`/dashboard/posts/${post.id}`} style={style} onClick={clickGuard} title={chipTitle(post)} className={`${className} ${COMPACT_CHIP} ${chipTone(post)} ${isDragging ? "opacity-70" : ""}`} {...listeners} {...attributes}>
      <CompactChipBody post={post} />
    </Link>
  );
}

function ChipLink({ post, className }: { post: CalendarChip; className: string }) {
  return (
    <Link href={`/dashboard/posts/${post.id}`} title={chipTitle(post)} className={`${className} ${COMPACT_CHIP} ${chipTone(post)}`}>
      <CompactChipBody post={post} />
    </Link>
  );
}

/** Overflow list item: same drag behaviour as a cell chip, under a distinct draggable id. */
function OverflowItem({ post, onNavigate }: { post: CalendarChip; onNavigate: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `${OVERFLOW_PREFIX}${post.id}`, disabled: !post.draggable });
  return (
    <Link
      ref={setNodeRef}
      href={`/dashboard/posts/${post.id}`}
      onClick={(event) => {
        clickGuard(event);
        if (!event.defaultPrevented) onNavigate();
      }}
      title={chipTitle(post)}
      className={`block overflow-hidden rounded-xl px-2 py-1.5 text-xs ${chipTone(post)} ${isDragging ? "opacity-70" : ""}`}
      {...listeners}
      {...attributes}
    >
      <FullBody post={post} />
    </Link>
  );
}
