import { PickBrand } from "@/components/pick-brand";
import { SettingsForm } from "@/components/settings-form";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";

export default async function SettingsPage() {
  const user = await requireUser();
  const { current, all } = await resolveWorkspace(user.id);
  if (!current) return null;
  if (all) return <PickBrand what="Business Profile" />;
  return (
    <SettingsForm
      canEdit={hasRole(current.role, "ADMIN")}
      name={current.workspace.name}
      timezone={current.workspace.timezone}
      profileName={user.name ?? ""}
      email={user.email}
    />
  );
}
