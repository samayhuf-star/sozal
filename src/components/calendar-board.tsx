"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { useEffect, useState, useTransition } from "react";

import { reschedulePost } from "@/actions/posts";
import { PostMediaPreview, type PostMediaItem } from "@/components/post-media-preview";
import { StatusPill } from "@/components/status-pill";

export interface CalendarChip {
  id: string;
  title: string;
  time: string;
  status: string;
  draggable: boolean;
  account: string;
  media?: PostMediaItem[];
}

export interface CalendarDay {
  key: string;
  label: string;
  inMonth: boolean;
  posts: CalendarChip[];
}

let suppressClick = false;

export function CalendarBoard({ view, days }: { view: "month" | "week" | "list"; days: CalendarDay[] }) {
  const router = useRouter();
  const [dragEnabled, setDragEnabled] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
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
      await reschedulePost(postId, day);
      router.refresh();
    });
  }

  if (view === "list") {
    return (
      <div className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
        {posts.length === 0 ? <p className="p-8 text-sm text-muted-foreground">Nothing in this range.</p> : null}
        {posts.map((post) => (
          <Link key={post.id} href={`/dashboard/posts/${post.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/50">
            <span className="flex min-w-0 items-center gap-3">
              <PostMediaPreview media={post.media ?? []} compact />
              <span className="min-w-0">
                <span className="text-muted-foreground">{post.day} · {post.time}</span>
                <span className="mt-1 block truncate font-medium">{post.title}</span>
              </span>
            </span>
            <StatusPill status={post.status} className="shrink-0" />
          </Link>
        ))}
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
    <div className={`min-h-16 min-w-0 rounded-xl bg-secondary/50 p-1 md:min-h-28 md:rounded-2xl md:p-2 ${muted ? "opacity-40" : ""}`}>
      <p className="truncate text-[10px] text-muted-foreground md:text-xs">{day.label}</p>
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
    <div ref={setNodeRef} className={`min-h-16 min-w-0 overflow-hidden rounded-xl bg-secondary/50 p-1 md:min-h-28 md:rounded-2xl md:p-2 ${muted ? "opacity-40" : ""} ${isOver ? "shadow-[0_0_0_1px_var(--foreground)]" : ""}`}>
      <p className="truncate text-[10px] text-muted-foreground md:text-xs">{day.label}</p>
      <div className="mt-2 space-y-1">
        {day.posts.map((post) => (
          <DraggableChip key={post.id} post={post} />
        ))}
      </div>
    </div>
  );
}

function chipTone(status: string) {
  if (status === "FAILED" || status === "PARTIAL") return "bg-[var(--rose-tile)]";
  if (status === "PUBLISHED") return "bg-secondary";
  return "bg-background";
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
      className={`block overflow-hidden rounded-lg px-1.5 py-1 text-[10px] md:rounded-xl md:px-2 md:text-xs ${chipTone(post.status)} ${isDragging ? "opacity-70" : ""}`}
      {...listeners}
      {...attributes}
    >
      <span className="flex items-start gap-1">
        <ChipThumb post={post} />
        <span className="min-w-0 flex-1">
          <span className="text-muted-foreground">{post.time}</span>
          <span className="mt-0.5 block truncate font-medium">{post.title}</span>
        </span>
      </span>
    </Link>
  );
}

function ChipLink({ post }: { post: CalendarChip }) {
  return (
    <Link href={`/dashboard/posts/${post.id}`} className={`block overflow-hidden rounded-lg px-1.5 py-1 text-[10px] md:rounded-xl md:px-2 md:text-xs ${chipTone(post.status)}`}>
      <span className="flex items-start gap-1">
        <ChipThumb post={post} />
        <span className="min-w-0 flex-1">
          <span className="text-muted-foreground">{post.time}</span>
          <span className="mt-0.5 block truncate font-medium">{post.title}</span>
        </span>
      </span>
    </Link>
  );
}

function ChipThumb({ post }: { post: CalendarChip }) {
  return <PostMediaPreview media={post.media ?? []} compact className="size-7 md:size-8" />;
}
