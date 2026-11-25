"use client";

import { useState } from "react";

import { inviteMember, removeMember } from "@/actions/team";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function TeamManager({
  canInvite,
  members,
  invites,
}: {
  canInvite: boolean;
  members: { id: string; email: string; name: string | null; role: string }[];
  invites: { email: string; role: string }[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(formData: FormData) {
    setPending(true);
    const result = await inviteMember(String(formData.get("email") ?? ""), formData.get("role") as "ADMIN" | "EDITOR" | "VIEWER");
    setPending(false);
    if (!result.ok) setError(result.error);
    else window.location.reload();
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-normal tracking-[-0.03em]">Team</h1>
        <p className="mt-1 text-sm text-muted-foreground">Invite people to this brand. The link in the email expires in 7 days.</p>
      </div>
      <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
        {members.map((member) => (
          <li key={member.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
            <span>
              <span className="font-medium">{member.name ?? member.email}</span>
              <span className="mt-1 block text-muted-foreground">{member.email} · {member.role.toLowerCase()}</span>
            </span>
            {canInvite && member.role !== "OWNER" ? (
              <Button size="sm" variant="ghost" onClick={() => removeMember(member.id).then(() => window.location.reload())}>Remove</Button>
            ) : null}
          </li>
        ))}
      </ul>
      {invites.length > 0 ? (
        <div>
          <h2 className="text-sm font-medium">Pending invites</h2>
          <ul className="mt-2 text-sm text-muted-foreground">
            {invites.map((invite) => (
              <li key={invite.email}>{invite.email} · {invite.role.toLowerCase()}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {canInvite ? (
        <form action={onSubmit} className="max-w-md space-y-3">
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role">Role</Label>
            <select id="role" name="role" className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" defaultValue="EDITOR">
              <option value="ADMIN">Admin</option>
              <option value="EDITOR">Editor</option>
              <option value="VIEWER">Viewer</option>
            </select>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send invite"}</Button>
        </form>
      ) : null}
    </div>
  );
}
