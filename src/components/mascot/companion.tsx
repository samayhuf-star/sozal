"use client";

import { useEffect, useRef, useState } from "react";

import { Fox } from "@/components/mascot/fox";
import { MASCOT_KEY, type MascotMood } from "@/lib/mascot";

import "./pip.css";

type Mood = MascotMood | "roam";

const FORCED = new Set(["happy", "sad", "sleepy", "surprised", "excited"]);

export function MascotCompanion() {
  const [enabled, setEnabled] = useState(false);
  const [mood, setMood] = useState<Mood>("roam");
  const mover = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const moodRef = useRef<Mood>("roam");

  useEffect(() => {
    const saved = localStorage.getItem(MASCOT_KEY) !== "off";
    queueMicrotask(() => setEnabled(saved));
    const onToggle = (event: Event) => setEnabled(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener("postly:mascot", onToggle);
    return () => window.removeEventListener("postly:mascot", onToggle);
  }, []);

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    if (!enabled) return;
    const node = mover.current;
    const turn = face.current;
    if (!node || !turn) return;
    const moverNode = node;
    const faceNode = turn;

    const params = new URLSearchParams(window.location.search);
    const forced = params.get("mood");
    const locked = forced && FORCED.has(forced) ? (forced as MascotMood) : null;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let frame = 0;
    let x = Math.max(24, window.innerWidth - 150);
    let y = Math.max(80, window.innerHeight - 150);
    let tx = x;
    let ty = y;
    let idleAt = performance.now();
    let nextWhim = performance.now() + 14000;
    let holdUntil = 0;

    if (locked) {
      moodRef.current = locked;
      queueMicrotask(() => setMood(locked));
    }

    function small() {
      return window.innerWidth < 760;
    }

    function place() {
      moverNode.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      faceNode.style.transform = `scaleX(${tx < x - 1 ? -1 : 1})`;
    }

    function park() {
      const compact = small();
      x = Math.max(12, window.innerWidth - (compact ? 108 : 148));
      y = Math.max(72, window.innerHeight - (compact ? 120 : 148));
      tx = x + 1;
      ty = y;
      place();
    }

    function retarget() {
      const pad = 16;
      const minY = Math.max(140, window.innerHeight * 0.58);
      tx = pad + Math.random() * Math.max(40, window.innerWidth - 160);
      ty = minY + Math.random() * Math.max(24, window.innerHeight - minY - 120);
    }

    function show(next: Mood, ms: number) {
      if (locked) return;
      moodRef.current = next;
      setMood(next);
      holdUntil = performance.now() + ms;
    }

    function onMood(event: Event) {
      const detail = (event as CustomEvent<{ mood: MascotMood; ms?: number }>).detail;
      if (!detail?.mood) return;
      show(detail.mood, detail.ms ?? 4200);
    }

    function wake() {
      idleAt = performance.now();
      if (!locked && moodRef.current === "sleepy") show("roam", 0);
    }

    if (reduce || small() || locked) park();
    else retarget();

    function tick(now: number) {
      const parked = reduce || small() || Boolean(locked);
      if (parked) {
        park();
      } else {
        x += (tx - x) * 0.035;
        y += (ty - y) * 0.035;
        if (Math.hypot(tx - x, ty - y) < 8) retarget();
        place();
        if (now > holdUntil && moodRef.current !== "roam" && moodRef.current !== "sleepy") {
          moodRef.current = "roam";
          setMood("roam");
        }
        if (now - idleAt > 28000 && moodRef.current === "roam") {
          moodRef.current = "sleepy";
          setMood("sleepy");
        }
        if (now > nextWhim && moodRef.current === "roam") {
          nextWhim = now + 16000 + Math.random() * 14000;
          if (Math.random() < 0.5) show(Math.random() < 0.5 ? "surprised" : "happy", 1700);
        }
      }
      if (document.visibilityState === "visible") frame = requestAnimationFrame(tick);
    }

    frame = requestAnimationFrame(tick);
    const onVisibility = () => {
      if (document.visibilityState === "visible") frame = requestAnimationFrame(tick);
    };
    window.addEventListener("postly:mood", onMood);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("postly:mood", onMood);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden max-[479px]:hidden">
      <div ref={mover} data-pip="" className="absolute top-0 left-0 will-change-transform">
        <div className="relative max-md:origin-top-left max-md:scale-75">
          <div ref={face} className="origin-center">
            <Fox mood={mood} />
          </div>
          <button
            type="button"
            aria-label="Hide Pip"
            className="pointer-events-auto absolute -top-1 right-0 grid size-5 place-items-center rounded-full bg-card text-[11px] leading-none text-muted-foreground ring-1 ring-border"
            onClick={() => {
              localStorage.setItem(MASCOT_KEY, "off");
              setEnabled(false);
              window.dispatchEvent(new CustomEvent("postly:mascot", { detail: false }));
            }}
          >
            ×
          </button>
        </div>
      </div>
    </div>
  );
}
