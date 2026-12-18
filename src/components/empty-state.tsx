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
    <div className={cn("rounded-xl border border-dashed border-border-strong bg-card text-center", compact ? "px-5 py-8" : "px-6 py-14", className)}>
      {Icon ? (
        <span className="mx-auto mb-4 grid size-11 place-items-center rounded-xl border border-brand-300 bg-brand-50 text-primary">
          <Icon className="size-5" strokeWidth={1.75} />
        </span>
      ) : null}
      <p className={cn("font-semibold tracking-[-0.02em]", compact ? "text-lg" : "text-[22px]")}>{title}</p>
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
      ? "bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(10,37,64,0.12)] hover:bg-primary-hover"
      : "border border-border bg-card text-foreground hover:border-border-strong hover:bg-muted";
  const cls = `inline-flex h-10 items-center rounded-full px-5 text-sm font-medium transition-colors ${tone}`;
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
