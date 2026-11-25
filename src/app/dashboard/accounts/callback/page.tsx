import { redirect } from "next/navigation";

import { importLiveAccounts } from "@/actions/accounts";

export default async function AccountCallbackPage({
  searchParams,
}: {
  searchParams: Promise<{ accountIds?: string; isSuccess?: string; error?: string }>;
}) {
  const params = await searchParams;
  if (params.error || params.isSuccess === "false") {
    redirect("/dashboard/accounts?connected=failed");
  }
  const ids = (params.accountIds ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (ids.length) await importLiveAccounts(ids);
  redirect("/dashboard/accounts");
}
