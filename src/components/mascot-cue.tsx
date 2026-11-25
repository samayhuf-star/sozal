"use client";

import { useEffect } from "react";

import { cueMascot, type MascotMood } from "@/lib/mascot";

export function MascotCue({ mood, ms = 5600 }: { mood: MascotMood; ms?: number }) {
  useEffect(() => {
    const id = window.setTimeout(() => cueMascot(mood, ms), 400);
    return () => window.clearTimeout(id);
  }, [mood, ms]);
  return null;
}
