import Link from "next/link";
import { Activity, ChevronRight } from "lucide-react";

import { PickBrand } from "@/components/pick-brand";
import { SettingsForm } from "@/components/settings-form";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";

function JobsLink() {
  return (
    <Link href="/dashboard/settings/jobs" className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3.5 text-sm ring-1 ring-foreground/10 hover:bg-secondary/50">
      <span className="grid size-9 place-items-center rounded-xl bg-secondary">
        <Activity className="size-4" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Jobs &amp; activity</span>
        <span className="block text-[12px] text-muted-foreground">Background publishing, syncs and connection checks, with retries.</span>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" />
    </Link>
  );
}

export default async function SettingsPage() {
  const user = await requireUser();
  const { current, all } = await resolveWorkspace(user.id);
  if (!current) return null;
  if (all) {
    return (
      <div className="space-y-6">
        <PickBrand what="Business Profile" />
        <JobsLink />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <SettingsForm
        canEdit={hasRole(current.role, "ADMIN")}
        name={current.workspace.name}
        timezone={current.workspace.timezone}
        autopilotAutoApprove={current.workspace.autopilotAutoApprove}
        profileName={user.name ?? ""}
        email={user.email}
      />
      <JobsLink />
    </div>
  );
}
