"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronsUpDown, Plus } from "lucide-react";

import { switchWorkspace } from "@/actions/workspace";
import { BrandAvatar } from "@/components/brand-avatar";
import { NewBrandDialog } from "@/components/new-brand-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface SwitcherBrand {
  id: string;
  name: string;
  role: string;
  logoUrl?: string | null;
}

export function BrandSwitcher({
  workspace,
  memberships,
  canCreate,
  limitMessage,
  onNavigate,
}: {
  workspace: SwitcherBrand;
  memberships: SwitcherBrand[];
  canCreate: boolean;
  limitMessage: string;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [newOpen, setNewOpen] = useState(false);

  function selectBrand(id: string) {
    if (id === workspace.id) return;
    startTransition(async () => {
      await switchWorkspace(id);
      router.refresh();
      onNavigate?.();
    });
  }

  return (
    <div className="px-1">
      <p className="px-1 text-xs text-muted-foreground">Brand</p>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={pending}
          className="mt-1 flex w-full items-center gap-2 rounded-xl border border-input bg-background px-2 py-2 text-left text-sm text-foreground outline-none hover:bg-secondary/70 disabled:opacity-60"
        >
          <BrandAvatar name={workspace.name} logoUrl={workspace.logoUrl} />
          <span className="min-w-0 flex-1 truncate font-medium">{workspace.name}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[--radix-dropdown-menu-trigger-width] min-w-56">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Switch brand</DropdownMenuLabel>
          {memberships.map((member) => (
            <DropdownMenuItem
              key={member.id}
              onSelect={() => selectBrand(member.id)}
              className={member.id === workspace.id ? "bg-secondary" : undefined}
            >
              <BrandAvatar name={member.name} logoUrl={member.logoUrl} />
              <span className="min-w-0 flex-1 truncate">{member.name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              setNewOpen(true);
            }}
          >
            <Plus className="size-4" />
            + New brand
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              router.push("/dashboard/brands");
              onNavigate?.();
            }}
          >
            Manage brands
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewBrandDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        blocked={!canCreate}
        blockMessage={limitMessage}
      />
    </div>
  );
}
