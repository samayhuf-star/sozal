"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LayoutGrid } from "lucide-react";
import { toast } from "sonner";

import { switchWorkspace } from "@/actions/workspace";
import { errorMessage } from "@/lib/action-toast";

/** Switches the dashboard to the "All brands" scope. */
export function ViewAllBrandsButton({ label = "View all brands", primary = true }: { label?: string; primary?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await switchWorkspace("all");
          if (result && !result.ok) {
            toast.error(errorMessage((result as { error?: string }).error, "Couldn't switch to all brands."));
            return;
          }
          toast.success("Showing all brands");
          router.refresh();
        })
      }
      className={`inline-flex h-10 items-center gap-1.5 rounded-full px-5 text-sm font-medium disabled:opacity-60 ${
        primary ? "bg-primary text-primary-foreground" : "bg-background text-foreground shadow-[0_0_0_1px_var(--border)]"
      }`}
    >
      <LayoutGrid className="size-4" strokeWidth={1.75} />
      {pending ? "Switching…" : label}
    </button>
  );
}
