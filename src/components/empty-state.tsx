import Link from "next/link";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type EmptyAction = { label: string; href?: string; onClick?: () => void; variant?: "primary" | "secondary" } | React.ReactElement;

function isElement(action: EmptyAction): action is React.ReactElement {
  return typeof action === "object" && action !== null && "props" in action && "type" in action;
}

/** Reusable empty state: says why it's empty and what to do next. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  className,
  compact,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: EmptyAction;
  secondaryAction?: EmptyAction;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={cn("rounded-[24px] bg-secondary text-center", compact ? "px-5 py-8" : "px-6 py-14", className)}>
      {Icon ? (
        <span className="mx-auto mb-4 grid size-11 place-items-center rounded-2xl bg-background text-muted-foreground">
          <Icon className="size-5" strokeWidth={1.75} />
        </span>
      ) : null}
      <p className={cn("font-normal tracking-[-0.02em]", compact ? "text-lg" : "text-[24px]")}>{title}</p>
      {description ? <div className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{description}</div> : null}
      {action || secondaryAction ? (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {action ? <ActionButton action={action} primary /> : null}
          {secondaryAction ? <ActionButton action={secondaryAction} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function ActionButton({ action, primary }: { action: EmptyAction; primary?: boolean }) {
  if (isElement(action)) return action;
  const tone =
    (action.variant ?? (primary ? "primary" : "secondary")) === "primary"
      ? "bg-primary text-primary-foreground"
      : "bg-background text-foreground shadow-[0_0_0_1px_var(--border)]";
  const cls = `inline-flex h-10 items-center rounded-full px-5 text-sm font-medium ${tone}`;
  if (action.href) {
    return (
      <Link href={action.href} className={cls}>
        {action.label}
      </Link>
    );
  }
  return (
    <button type="button" onClick={action.onClick} className={cls}>
      {action.label}
    </button>
  );
}
