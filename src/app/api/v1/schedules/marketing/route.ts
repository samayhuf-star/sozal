import { corsPreflight, jsonError, jsonOk, requireApiAuth } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { readJsonObject, requireMarketingWriter } from "@/lib/api-marketing";
import { createMarketingItem, getMergedMarketingSchedule as getContentMarketingSchedule, listMarketingItems, parseMarketingInput } from "@/lib/content-marketing/local";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * The next 30 days of the Content Marketing schedule: the shared feed plus items created or edited in Sozal.
 * ?refresh=1 bypasses the 5 minute cache. Also returns a flat "items" list with each item's id and day.
 */
export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const [{ result, items }] = await Promise.all([listMarketingItems()]);
  const schedule = refresh ? await getContentMarketingSchedule({ refresh }) : result;
  return jsonOk({ schedule, items });
});

/** Create a Content Marketing Schedule item in Sozal (admin token, write scope). */
export const POST = withApi(async (request: Request) => {
  const auth = await requireMarketingWriter(request);
  if ("error" in auth) return auth.error;
  const body = await readJsonObject(request);
  if (!body) return jsonError("Send the item as a JSON object.", 400);
  const parsed = parseMarketingInput(body);
  if (!parsed.ok) return jsonError(parsed.error, parsed.status);
  const result = await createMarketingItem(parsed.data, auth.principal.source === "token" ? auth.principal.userId ?? null : null);
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ item: result.item }, 201);
});

export const OPTIONS = corsPreflight;
