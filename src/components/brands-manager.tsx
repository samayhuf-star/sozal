"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { deleteBrand, switchWorkspace, updateBrand } from "@/actions/workspace";
import { BrandAvatar } from "@/components/brand-avatar";
import { BrandEditorDialog, type EditorAccount } from "@/components/brand-editor-dialog";
import { useDeleteGuard } from "@/lib/use-delete-guard";
import { NetworkMark } from "@/components/network-mark";
import { NewBrandDialog } from "@/components/new-brand-dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fileToLogoDataUrl } from "@/lib/brand-logo";
import { BRAND_ROW_PLATFORMS, platformById } from "@/lib/platforms";
import { TIMEZONES } from "@/lib/time";
import { runAction } from "@/lib/action-toast";

interface BrandAccount {
  id: string;
  platform: string;
  username: string;
}

interface BrandRow {
  id: string;
  name: string;
  timezone: string;
  description?: string | null;
  logoUrl?: string | null;
  role: string;
  accounts: BrandAccount[];
  allAccounts: EditorAccount[];
}

interface ConnectNotice {
  added?: string;
  connected?: string;
  network?: string;
  reason?: string;
}

export function BrandsManager({
  currentId,
  brands,
  canCreate,
  limitMessage,
  used,
  limit,
  planName,
  initialEditId = null,
  notice,
}: {
  initialEditId?: string | null;
  notice?: ConnectNotice;
  currentId: string;
  brands: BrandRow[];
  canCreate: boolean;
  limitMessage: string;
  used: number;
  limit: number;
  planName: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [newOpen, setNewOpen] = useState(false);
  const [editing, setEditing] = useState<BrandRow | null>(null);
  const [deleting, setDeleting] = useState<BrandRow | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [error, setError] = useState<string | null>(null);
  const [editorId, setEditorId] = useState<string | null>(initialEditId);
  const editorBrand = brands.find((brand) => brand.id === editorId) ?? null;

  // Back from a social sign-in started in the brand editor: say what happened, then clean the address bar.
  useEffect(() => {
    if (!notice || (!notice.added && !notice.connected)) return;
    if (notice.added === "1") toast.success("Account connected to this brand.");
    else if (notice.added === "same") toast.info("That network gave back an account this brand already had.");
    else if (notice.connected === "failed") toast.error(notice.reason ? `${notice.network ?? "That network"} did not connect: ${notice.reason}` : `${notice.network ?? "That network"} did not connect. Try again.`);
    router.replace(initialEditId ? `/dashboard/brands?edit=${initialEditId}` : "/dashboard/brands", { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function closeEditor() {
    setEditorId(null);
    if (initialEditId) router.replace("/dashboard/brands", { scroll: false });
  }

  const deleteGuard = useDeleteGuard(async () => {
    if (!deleting) return false;
    const name = deleting.name;
    const result = await runAction(deleteBrand(deleting.id, name), { loading: "Deleting brand…", success: `${name} deleted`, error: "Couldn't delete brand" });
    if (!result?.ok) {
      if (result) setError(result.error);
      return false;
    }
    setDeleting(null);
    router.refresh();
    router.push("/dashboard");
    return true;
  });

  function canManage(role: string) {
    return role === "OWNER" || role === "ADMIN";
  }

  function openAccounts(brandId: string) {
    startTransition(async () => {
      if (brandId !== currentId) {
        await switchWorkspace(brandId);
      }
      router.push("/dashboard/accounts");
    });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Brands</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {Number.isFinite(limit)
              ? `${planName}: ${used} of ${limit} brand${limit === 1 ? "" : "s"} on your plan. Switching stays until you change it.`
              : `${planName}: ${used} brand${used === 1 ? "" : "s"} · Unlimited. Switching stays until you change it.`}
          </p>
        </div>
        <Button type="button" onClick={() => setNewOpen(true)}>
          + New brand
        </Button>
      </div>

      <ul className="space-y-3">
        {brands.map((brand) => (
          <li
            key={brand.id}
            className="cursor-pointer rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-muted/40"
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("button, a, input, select, textarea, [role='button']")) return;
              setEditorId(brand.id);
            }}
          >
            <div className="flex flex-wrap items-center gap-3">
              <BrandAvatar name={brand.name} logoUrl={brand.logoUrl} size="md" />
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="truncate font-medium">{brand.name}</span>
                  {brand.id === currentId ? (
                    <span className="text-xs font-normal text-muted-foreground">Current</span>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  {brand.timezone} · {brand.role.toLowerCase()}
                </p>
                {brand.description ? <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{brand.description}</p> : null}
                <BrandNetworkIcons
                  brandId={brand.id}
                  accounts={brand.accounts}
                  disabled={pending}
                  onOpenAccounts={openAccounts}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => setEditorId(brand.id)} aria-label={`Edit ${brand.name}`}>
                  <Pencil className="size-3.5" /> Edit
                </Button>
                {brand.id !== currentId ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() => {
                      startTransition(async () => {
                        const result = await runAction(switchWorkspace(brand.id), { success: `Switched to ${brand.name}`, error: "Couldn't switch brand" });
                        if (result?.ok) router.refresh();
                      });
                    }}
                  >
                    Switch
                  </Button>
                ) : null}
                {canManage(brand.role) ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => { setEditing(brand); setError(null); }}>
                    Rename
                  </Button>
                ) : null}
                {brand.role === "OWNER" ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => { deleteGuard.reset(); setDeleting(brand); setDeleteStep(1); setError(null); }}>
                    Delete
                  </Button>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {editorBrand ? <BrandEditorDialog key={editorBrand.id} brand={editorBrand} currentId={currentId} onClose={closeEditor} /> : null}

      <NewBrandDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        blocked={!canCreate}
        blockMessage={limitMessage}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Edit brand</DialogTitle>
            <DialogDescription>Rename, change the timezone, or add a logo.</DialogDescription>
          </DialogHeader>
          {editing ? (
            <form
              className="space-y-4"
              action={async (formData) => {
                let logo: string | undefined;
                const file = formData.get("logo");
                if (file instanceof File && file.size > 0) {
                  try {
                    logo = await fileToLogoDataUrl(file);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Could not read that logo.");
                    return;
                  }
                }
                const result = await runAction(
                  updateBrand(editing.id, String(formData.get("name") ?? ""), String(formData.get("timezone") ?? ""), logo),
                  { success: "Brand saved", error: "Couldn't save brand" },
                );
                if (!result?.ok) {
                  if (result) setError(result.error);
                  return;
                }
                setEditing(null);
                router.refresh();
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="edit-brand-name">Brand name</Label>
                <Input id="edit-brand-name" name="name" required defaultValue={editing.name} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-brand-logo">Logo (optional)</Label>
                <Input id="edit-brand-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-brand-timezone">Timezone</Label>
                <select
                  id="edit-brand-timezone"
                  name="timezone"
                  defaultValue={editing.timezone}
                  className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                >
                  {TIMEZONES.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </select>
              </div>
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              <DialogFooter>
                <Button type="submit">Save</Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(open) => { if (!open) { deleteGuard.reset(); setDeleting(null); } }}>
        <DialogContent className="max-w-md rounded-2xl">
          {deleting ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>{deleteStep === 1 ? `Are you sure you want to delete ${deleting.name}?` : `Click again to permanently delete ${deleting.name}`}</DialogTitle>
                <DialogDescription>
                  This removes the brand and its accounts, queue, calendar, library, and analytics.
                </DialogDescription>
              </DialogHeader>
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => { deleteGuard.reset(); setDeleting(null); }}>
                  Cancel
                </Button>
                {deleteStep === 1 ? (
                  <Button key="delete-step-1" type="button" variant="destructive" onClick={() => { deleteGuard.arm(); setDeleteStep(2); }}>
                    Yes, continue
                  </Button>
                ) : (
                  <Button key="delete-step-2" variant="destructive" {...deleteGuard.buttonProps}>
                    Delete brand
                  </Button>
                )}
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BrandNetworkIcons({
  brandId,
  accounts,
  disabled,
  onOpenAccounts,
}: {
  brandId: string;
  accounts: BrandAccount[];
  disabled: boolean;
  onOpenAccounts: (brandId: string) => void;
}) {
  const connected = new Map(accounts.map((account) => [account.platform, account]));
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-1">
      {BRAND_ROW_PLATFORMS.map((platform) => {
        const account =
          connected.get(platform.id) ??
          (platform.id === "TIKTOK" ? connected.get("TIKTOK_BUSINESS") : undefined);
        const markPlatform = account?.platform ?? platform.id;
        const label = platformById(markPlatform)?.label ?? platform.label;
        const handle = account ? account.username.replace(/^@/, "") : null;
        const sameNetwork = accounts.filter((row) => row.platform === markPlatform);
        const tooltip = sameNetwork.length > 1
          ? `${label} · ${sameNetwork.map((row) => `@${row.username.replace(/^@/, "")}`).join(", ")}`
          : handle ? `${label} · @${handle}` : `Connect ${label}`;
        return (
          <Tooltip key={platform.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onOpenAccounts(brandId)}
                className="rounded-md disabled:opacity-50"
                aria-label={tooltip}
              >
                <NetworkMark platform={markPlatform} size="sm" tone={account ? "color" : "muted"} />
              </button>
            </TooltipTrigger>
            <TooltipContent>{tooltip}</TooltipContent>
          </Tooltip>
        );
      })}
    </span>
  );
}
