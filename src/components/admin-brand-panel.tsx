"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useDeleteGuard } from "@/lib/use-delete-guard";

import {
  adminCreateBrandAction,
  adminDeleteBrandAction,
  adminDeletePostAction,
  adminDisconnectAccountAction,
  adminRemoveMemberAction,
  adminSetMemberAction,
  adminUpdateBrandAction,
  adminUpdatePostAction,
} from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const selectClass = "h-11 rounded-full border border-input bg-card px-3 text-sm";
const PLANS = ["TRIAL", "INDIVIDUAL", "AGENCY", "ENTERPRISE"];
const STATUSES = ["NONE", "TRIALING", "ACTIVE", "PAST_DUE", "CANCELED", "INCOMPLETE"];
const ROLES = ["OWNER", "ADMIN", "EDITOR", "VIEWER"];

export type AdminBrand = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  hasLogo: boolean;
  ownerEmail: string;
  plan: string;
  billingStatus: string;
  trialEndsAt: string | null;
  members: { userId: string; email: string; name: string | null; role: string }[];
  accounts: { id: string; platform: string; username: string; health: string }[];
  posts: { id: string; title: string | null; caption: string; status: string; scheduledAt: string | null; hasRemote: boolean }[];
};

export function AdminBrandPanel({ brand, timezones }: { brand: AdminBrand; timezones: readonly string[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [editingPost, setEditingPost] = useState<string | null>(null);
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);
  const deleteGuard = useDeleteGuard(async () => {
    const result = await adminDeleteBrandAction({ brandId: brand.id, confirmName: brand.name });
    setDeleteStep(0);
    if (result.ok) router.push("/admin/workspaces");
    else setMessage(result.error ?? "Could not delete.");
    return true;
  });
  const say = (result: { ok: boolean; error?: string }, okText: string) => {
    setMessage(result.ok ? okText : (result.error ?? "Something went wrong."));
    if (result.ok) router.refresh();
  };

  return (
    <div className="space-y-8">
      {message ? <p className="rounded-xl bg-muted px-3 py-2 text-sm">{message}</p> : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Brand settings</h2>
        <form
          className="grid gap-3 rounded-xl p-4 border border-border bg-card shadow-card sm:grid-cols-2"
          action={async (fd) => {
            const result = await adminUpdateBrandAction({
              brandId: brand.id,
              name: String(fd.get("name") ?? ""),
              slug: String(fd.get("slug") ?? ""),
              timezone: String(fd.get("timezone") ?? brand.timezone),
              ownerEmail: String(fd.get("ownerEmail") ?? "") === brand.ownerEmail ? undefined : String(fd.get("ownerEmail") ?? ""),
              plan: String(fd.get("plan") ?? ""),
              billingStatus: String(fd.get("billingStatus") ?? ""),
              trialEndsAt: String(fd.get("trialEndsAt") ?? "") || null,
            });
            say(result, "Brand saved.");
          }}
        >
          <label className="space-y-1 text-sm">Name<Input name="name" defaultValue={brand.name} required /></label>
          <label className="space-y-1 text-sm">Slug<Input name="slug" defaultValue={brand.slug} required /></label>
          <label className="space-y-1 text-sm">
            Timezone
            <select name="timezone" defaultValue={brand.timezone} className={`${selectClass} w-full`}>
              {timezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">Owner (billing) email<Input name="ownerEmail" type="email" defaultValue={brand.ownerEmail} /></label>
          <label className="space-y-1 text-sm">
            Owner plan
            <select name="plan" defaultValue={brand.plan} className={`${selectClass} w-full`}>
              {PLANS.map((p) => <option key={p} value={p}>{p.toLowerCase()}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            Billing status
            <select name="billingStatus" defaultValue={brand.billingStatus} className={`${selectClass} w-full`}>
              {STATUSES.map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            Trial ends
            <Input name="trialEndsAt" type="date" defaultValue={brand.trialEndsAt ? brand.trialEndsAt.slice(0, 10) : ""} />
          </label>
          <div className="flex items-end gap-2">
            <Button type="submit">Save brand</Button>
            {brand.hasLogo ? (
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  if (!window.confirm("Remove this brand's logo?")) return;
                  say(await adminUpdateBrandAction({ brandId: brand.id, logo: null }), "Logo removed.");
                }}
              >
                Remove logo
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Plan and status are stored on the owner&apos;s billing account and do not limit access.
            Changing the owner moves the brand to that person&apos;s billing account and makes them an owner member.
          </p>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Members</h2>
        <form
          className="grid gap-2 rounded-xl p-4 border border-border bg-card shadow-card sm:grid-cols-3"
          action={async (fd) => {
            say(
              await adminSetMemberAction({ brandId: brand.id, email: String(fd.get("email") ?? ""), role: String(fd.get("role") ?? "EDITOR") }),
              "Member added.",
            );
          }}
        >
          <Input name="email" type="email" required placeholder="Email (new users are created)" />
          <select name="role" defaultValue="EDITOR" className={selectClass}>
            {ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
          </select>
          <Button type="submit">Add member</Button>
        </form>
        <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
          {brand.members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <a className="underline-offset-4 hover:underline" href={`/admin/users/${m.userId}`}>{m.name ?? m.email} <span className="text-muted-foreground">{m.email}</span></a>
              <div className="flex gap-2">
                <select
                  defaultValue={m.role}
                  className={selectClass}
                  onChange={async (e) => say(await adminSetMemberAction({ brandId: brand.id, userId: m.userId, role: e.target.value }), "Role updated.")}
                >
                  {ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={async () => {
                    if (!window.confirm(`Remove ${m.email} from ${brand.name}?`)) return;
                    say(await adminRemoveMemberAction({ brandId: brand.id, userId: m.userId }), "Member removed.");
                  }}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Social accounts</h2>
        <p className="text-xs text-muted-foreground">Connecting a new network needs its owner to sign in to that network, so it is done from the brand&apos;s Accounts page or the API connect link.</p>
        <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
          {brand.accounts.length === 0 ? <li className="px-4 py-3 text-sm text-muted-foreground">No accounts.</li> : null}
          {brand.accounts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span>{a.platform.toLowerCase()} · @{a.username} · <span className="text-muted-foreground">{a.health.toLowerCase()}</span></span>
              {a.health !== "DISCONNECTED" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={async () => {
                    if (!window.confirm(`Disconnect @${a.username} (${a.platform}) from ${brand.name}? Scheduled posts to it will fail.`)) return;
                    say(await adminDisconnectAccountAction(a.id), "Account disconnected.");
                  }}
                >
                  Disconnect
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Recent posts</h2>
        <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
          {brand.posts.length === 0 ? <li className="px-4 py-3 text-sm text-muted-foreground">No posts.</li> : null}
          {brand.posts.map((p) => {
            const editable = p.status !== "PUBLISHED" && p.status !== "PUBLISHING";
            const deletable = ["DRAFT", "SCHEDULED", "FAILED"].includes(p.status) && !p.hasRemote;
            return (
              <li key={p.id} className="space-y-2 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">{p.title || p.caption.slice(0, 60) || "(no caption)"}</span>
                    <span className="block text-muted-foreground">{p.status.toLowerCase()}{p.scheduledAt ? ` · ${new Date(p.scheduledAt).toLocaleString()}` : ""}</span>
                  </span>
                  <div className="flex gap-2">
                    {editable ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => setEditingPost(editingPost === p.id ? null : p.id)}>
                        {editingPost === p.id ? "Close" : "Edit"}
                      </Button>
                    ) : null}
                    {deletable ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={async () => {
                          if (!window.confirm("Delete this post permanently?")) return;
                          say(await adminDeletePostAction({ postId: p.id, confirm: "DELETE" }), "Post deleted.");
                        }}
                      >
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </div>
                {editingPost === p.id ? (
                  <form
                    className="space-y-2"
                    action={async (fd) => {
                      const result = await adminUpdatePostAction({ postId: p.id, title: String(fd.get("title") ?? ""), caption: String(fd.get("caption") ?? "") });
                      say(result, "Post updated.");
                      if (result.ok) setEditingPost(null);
                    }}
                  >
                    <Input name="title" defaultValue={p.title ?? ""} placeholder="Title" />
                    <Textarea name="caption" defaultValue={p.caption} rows={4} />
                    <Button type="submit" size="sm">Save post</Button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3 rounded-2xl p-4 ring-1 ring-destructive/40">
        <h2 className="text-lg font-medium text-destructive">Delete brand</h2>
        <p className="text-sm text-muted-foreground">Removes the brand with its accounts, posts, media and members. This cannot be undone.</p>
        <Button type="button" variant="destructive" onClick={() => { deleteGuard.reset(); setDeleteStep(1); }}>
          Delete brand
        </Button>
        <Dialog open={deleteStep > 0} onOpenChange={(open) => { if (!open) { deleteGuard.reset(); setDeleteStep(0); } }}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>{deleteStep === 1 ? `Are you sure you want to delete ${brand.name}?` : `Click again to permanently delete ${brand.name}`}</DialogTitle>
              <DialogDescription>Removes the brand with its accounts, posts, media and members. This cannot be undone.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { deleteGuard.reset(); setDeleteStep(0); }}>Cancel</Button>
              {deleteStep === 1 ? (
                <Button key="delete-step-1" type="button" variant="destructive" onClick={() => { deleteGuard.arm(); setDeleteStep(2); }}>Yes, continue</Button>
              ) : (
                <Button key="delete-step-2" variant="destructive" {...deleteGuard.buttonProps}>
                  Delete brand
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>
    </div>
  );
}

export function AdminCreateBrandForm({ timezones }: { timezones: readonly string[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <form
      className="grid gap-3 rounded-xl p-4 border border-border bg-card shadow-card sm:grid-cols-2 lg:grid-cols-4"
      action={async (fd) => {
        const result = await adminCreateBrandAction({
          name: String(fd.get("name") ?? ""),
          ownerEmail: String(fd.get("ownerEmail") ?? ""),
          timezone: String(fd.get("timezone") ?? "Asia/Kolkata"),
        });
        setMessage(result.ok ? "Brand created." : (result.error ?? "Could not create brand."));
        if (result.ok) router.refresh();
      }}
    >
      <Input name="name" required placeholder="Brand name" />
      <Input name="ownerEmail" type="email" required placeholder="Owner email" />
      <select name="timezone" defaultValue="Asia/Kolkata" className={selectClass}>
        {timezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
      </select>
      <Button type="submit">Create brand</Button>
      {message ? <p className="text-sm text-muted-foreground sm:col-span-2 lg:col-span-4">{message}</p> : null}
    </form>
  );
}

