"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  adminRemoveMemberAction,
  adminRevokeSessionsAction,
  adminSetMemberAction,
  adminUpdateUserExtrasAction,
  deleteAdminUser,
  updateAdminUser,
} from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const selectClass = "h-11 rounded-full border border-input bg-background px-3 text-sm";
const PLANS = ["TRIAL", "INDIVIDUAL", "AGENCY", "ENTERPRISE"];
const STATUSES = ["NONE", "TRIALING", "ACTIVE", "PAST_DUE", "CANCELED", "INCOMPLETE"];
const ROLES = ["OWNER", "ADMIN", "EDITOR", "VIEWER"];

export type AdminUserDetail = {
  id: string;
  email: string;
  name: string | null;
  platformRole: string;
  plan: string | null;
  billingStatus: string | null;
  trialEndsAt: string | null;
  internal: boolean;
  suspended: boolean;
  sessions: number;
  memberships: { brandId: string; brandName: string; role: string }[];
};

export function AdminUserDetailPanel({ user, brands }: { user: AdminUserDetail; brands: { id: string; name: string }[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const say = (result: { ok: boolean; error?: string }, okText: string) => {
    setMessage(result.ok ? okText : (result.error ?? "Something went wrong."));
    if (result.ok) router.refresh();
  };
  const memberOf = new Set(user.memberships.map((m) => m.brandId));

  return (
    <div className="space-y-8">
      {message ? <p className="rounded-xl bg-muted px-3 py-2 text-sm">{message}</p> : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Profile and billing</h2>
        <form
          className="grid gap-3 rounded-2xl p-4 ring-1 ring-foreground/10 sm:grid-cols-2"
          action={async (fd) => {
            const base = await updateAdminUser({
              userId: user.id,
              name: String(fd.get("name") ?? ""),
              role: String(fd.get("role")) !== user.platformRole ? String(fd.get("role")) : undefined,
              plan: String(fd.get("plan")) !== (user.plan ?? "") ? String(fd.get("plan")) : undefined,
            });
            if (!base.ok) return say(base, "");
            const email = String(fd.get("email") ?? "").trim();
            const extras = await adminUpdateUserExtrasAction({
              userId: user.id,
              email: email && email !== user.email ? email : undefined,
              billingStatus: String(fd.get("billingStatus") ?? "") || undefined,
              trialEndsAt: String(fd.get("trialEndsAt") ?? "") || null,
              internal: fd.get("internal") === "on",
            });
            say(extras, "User saved.");
          }}
        >
          <label className="space-y-1 text-sm">Email<Input name="email" type="email" defaultValue={user.email} required /></label>
          <label className="space-y-1 text-sm">Name<Input name="name" defaultValue={user.name ?? ""} /></label>
          <label className="space-y-1 text-sm">
            Platform role
            <select name="role" defaultValue={user.platformRole} className={`${selectClass} w-full`}>
              <option value="USER">user</option>
              <option value="ADMIN">admin</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            Plan
            <select name="plan" defaultValue={user.plan ?? "TRIAL"} className={`${selectClass} w-full`}>
              {PLANS.map((p) => <option key={p} value={p}>{p.toLowerCase()}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            Billing status
            <select name="billingStatus" defaultValue={user.billingStatus ?? ""} className={`${selectClass} w-full`}>
              <option value="">(unchanged)</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">Trial ends<Input name="trialEndsAt" type="date" defaultValue={user.trialEndsAt?.slice(0, 10) ?? ""} /></label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="internal" defaultChecked={user.internal} className="mt-1" />
            <span>
              Internal account (no limits)
              <span className="block text-xs text-muted-foreground">For your own brands only. Every brand this user owns gets unlimited accounts, brands and posts, and keeps scheduling after the trial. Owners listed in ADMIN_EMAILS are always internal.</span>
            </span>
          </label>
          <p className="text-xs text-muted-foreground sm:col-span-2">Changing the plan resets status and trial date to that plan&apos;s defaults first; the status and trial fields here are then applied on top. Changing the email signs the user out.</p>
          <Button type="submit" className="sm:col-span-2 sm:w-fit">Save user</Button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Brands</h2>
        <form
          className="grid gap-2 rounded-2xl p-4 ring-1 ring-foreground/10 sm:grid-cols-3"
          action={async (fd) => {
            say(
              await adminSetMemberAction({ brandId: String(fd.get("brandId") ?? ""), userId: user.id, role: String(fd.get("role") ?? "EDITOR") }),
              "Added to brand.",
            );
          }}
        >
          <select name="brandId" required className={selectClass} defaultValue="">
            <option value="" disabled>Choose a brand</option>
            {brands.filter((b) => !memberOf.has(b.id)).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select name="role" defaultValue="EDITOR" className={selectClass}>
            {ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
          </select>
          <Button type="submit">Add to brand</Button>
        </form>
        <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
          {user.memberships.length === 0 ? <li className="px-4 py-3 text-sm text-muted-foreground">Not a member of any brand.</li> : null}
          {user.memberships.map((m) => (
            <li key={m.brandId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <a className="hover:underline" href={`/admin/workspaces/${m.brandId}`}>{m.brandName}</a>
              <div className="flex gap-2">
                <select
                  defaultValue={m.role}
                  className={selectClass}
                  onChange={async (e) => say(await adminSetMemberAction({ brandId: m.brandId, userId: user.id, role: e.target.value }), "Role updated.")}
                >
                  {ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={async () => {
                    if (!window.confirm(`Remove ${user.email} from ${m.brandName}?`)) return;
                    say(await adminRemoveMemberAction({ brandId: m.brandId, userId: user.id }), "Removed from brand.");
                  }}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={async () => say(await updateAdminUser({ userId: user.id, suspended: !user.suspended }), user.suspended ? "Restored." : "Suspended.")}
        >
          {user.suspended ? "Restore account" : "Suspend account"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            if (!window.confirm(`Sign ${user.email} out of all ${user.sessions} sessions?`)) return;
            say(await adminRevokeSessionsAction(user.id), "Signed out everywhere.");
          }}
        >
          Sign out everywhere ({user.sessions})
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={async () => {
            const typed = window.prompt(`Type ${user.email} to delete this user permanently. Their billing account and any brands it owns are deleted too.`);
            if (!typed) return;
            const result = await deleteAdminUser({ userId: user.id, confirmEmail: typed });
            if (result.ok) router.push("/admin/users");
            else setMessage(result.error);
          }}
        >
          Delete user
        </Button>
      </section>
    </div>
  );
}
