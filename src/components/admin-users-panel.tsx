"use client";

import { useState } from "react";

import { createAdminUser, deleteAdminUser, sendUserInvite, updateAdminUser } from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type UserRow = {
  id: string;
  email: string;
  name: string | null;
  platformRole: "USER" | "ADMIN";
  plan: string | null;
  billingStatus: string | null;
  internal?: boolean;
  brands: number;
  suspended: boolean;
};

const selectClass = "h-11 rounded-full border border-input bg-background px-3 text-sm";

export function AdminUsersPanel({ users }: { users: UserRow[] }) {
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <form
        className="grid gap-3 rounded-2xl p-4 ring-1 ring-foreground/10 sm:grid-cols-2 lg:grid-cols-5"
        action={async (formData) => {
          const result = await createAdminUser({
            email: String(formData.get("email") ?? ""),
            name: String(formData.get("name") ?? ""),
            role: String(formData.get("role") ?? "USER"),
            plan: String(formData.get("plan") ?? "TRIAL"),
          });
          setMessage(result.ok ? `Added ${result.user?.email}.` : result.error);
        }}
      >
        <Input name="email" type="email" required placeholder="Email" />
        <Input name="name" placeholder="Name" />
        <select name="role" defaultValue="USER" className={selectClass}>
          <option value="USER">User</option>
          <option value="ADMIN">Admin</option>
        </select>
        <select name="plan" defaultValue="TRIAL" className={selectClass}>
          <option value="TRIAL">Trial</option>
          <option value="INDIVIDUAL">Individual</option>
          <option value="AGENCY">Agency</option>
          <option value="ENTERPRISE">Enterprise</option>
        </select>
        <Button type="submit">Add user</Button>
      </form>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
        {users.map((user) => (
          <li key={user.id} className="space-y-3 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <span className="font-medium">{user.name ?? user.email}</span>
                <span className="mt-1 block text-muted-foreground">
                  {user.email} · {user.platformRole.toLowerCase()} · {user.internal ? "internal (no limits)" : (user.plan ?? "no plan").toLowerCase()}
                  {!user.internal && user.billingStatus ? ` · ${user.billingStatus.toLowerCase()}` : ""} · {user.brands} brands
                  {user.suspended ? " · suspended" : ""}
                </span>
              </span>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <a href={`/admin/users/${user.id}`}>Manage</a>
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setEditing(editing === user.id ? null : user.id)}>
                  {editing === user.id ? "Close" : "Edit"}
                </Button>
                <form
                  action={async () => {
                    const result = await updateAdminUser({ userId: user.id, suspended: !user.suspended });
                    setMessage(result.ok ? (user.suspended ? "Restored." : "Suspended.") : result.error);
                  }}
                >
                  <Button type="submit" size="sm" variant="outline">{user.suspended ? "Restore" : "Suspend"}</Button>
                </form>
                <form
                  action={async () => {
                    const result = await sendUserInvite(user.id);
                    setMessage(result.ok ? `Invite sent to ${user.email}.` : result.error);
                  }}
                >
                  <Button type="submit" size="sm" variant="outline">Send invite</Button>
                </form>
                <form
                  action={async () => {
                    const typed = window.prompt(`Type ${user.email} to delete this user permanently.`);
                    if (!typed) return;
                    const result = await deleteAdminUser({ userId: user.id, confirmEmail: typed });
                    setMessage(result.ok ? `Deleted ${user.email}.` : result.error);
                  }}
                >
                  <Button type="submit" size="sm" variant="destructive">Delete</Button>
                </form>
              </div>
            </div>
            {editing === user.id ? (
              <form
                className="grid gap-2 sm:grid-cols-4"
                action={async (formData) => {
                  const result = await updateAdminUser({
                    userId: user.id,
                    name: String(formData.get("name") ?? ""),
                    role: String(formData.get("role") ?? user.platformRole),
                    plan: String(formData.get("plan") ?? user.plan ?? "TRIAL"),
                  });
                  setMessage(result.ok ? "User updated." : result.error);
                  if (result.ok) setEditing(null);
                }}
              >
                <Input name="name" defaultValue={user.name ?? ""} placeholder="Name" />
                <select name="role" defaultValue={user.platformRole} className={selectClass}>
                  <option value="USER">User</option>
                  <option value="ADMIN">Admin</option>
                </select>
                <select name="plan" defaultValue={user.plan ?? "TRIAL"} className={selectClass}>
                  <option value="TRIAL">Trial</option>
                  <option value="INDIVIDUAL">Individual</option>
                  <option value="AGENCY">Agency</option>
                  <option value="ENTERPRISE">Enterprise</option>
                </select>
                <Button type="submit" size="sm">Save</Button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
