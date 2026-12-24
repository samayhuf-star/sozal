import { corsPreflight, jsonOk, requireApiAuth } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { getContentMarketingSchedule } from "@/lib/content-marketing/schedule";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** The next 30 days of the Content Marketing schedule (read only). ?refresh=1 bypasses the 5 minute cache. */
export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const result = await getContentMarketingSchedule({ refresh });
  return jsonOk({ schedule: result });
});

export const OPTIONS = corsPreflight;
