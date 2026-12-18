"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";

import { DELETE_ARM_DELAY_MS, DeleteGuard } from "@/lib/delete-guard";

/** Props for the final destructive button of a two-step confirm. onConfirm resolves true when finished (guard resets). */
export function useDeleteGuard(onConfirm: () => Promise<boolean>) {
  const guard = useRef(new DeleteGuard());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ready, setReady] = useState(false);

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const arm = useCallback(() => {
    clear();
    guard.current.arm(Date.now());
    setReady(false);
    timer.current = setTimeout(() => setReady(true), DELETE_ARM_DELAY_MS);
  }, [clear]);

  const reset = useCallback(() => {
    clear();
    guard.current.reset();
    setReady(false);
  }, [clear]);

  useEffect(() => clear, [clear]);

  const buttonProps = {
    type: "button" as const,
    disabled: !ready,
    onPointerDown: () => guard.current.pointerDown(Date.now()),
    onKeyDown: (e: KeyboardEvent) => guard.current.keyDown(Date.now(), e.key, e.repeat),
    onClick: async (e: MouseEvent) => {
      e.preventDefault();
      if (!guard.current.click(Date.now(), e.detail)) return;
      let done = false;
      try {
        done = await onConfirm();
      } finally {
        if (done) reset();
        else guard.current.release();
      }
    },
  };
  return { arm, reset, ready, buttonProps };
}
