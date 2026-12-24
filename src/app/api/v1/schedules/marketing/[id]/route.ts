import { corsPreflight, jsonError, jsonOk } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { readJsonObject, requireMarketingWriter } from "@/lib/api-marketing";
import { deleteMarketingItem, listMarketingItems, parseMarketingInput, updateMarketingItem } from "@/lib/content-marketing/local";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** One Content Marketing Schedule item (feed item id, or "local:<id>"). */
export const GET = withApi(async (request: Request, ctx: Ctx) => {
  const { requireApiAuth } = await import("@/lib/api-auth");
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const id = decodeURIComponent((await ctx.params).id);
  const { items } = await listMarketingItems();
  const item = items.find((i) => i.id === id);
  if (!item) return jsonError("Schedule item not found.", 404);
  return jsonOk({ item });
});

/** Update or reschedule an item. Feed items are edited as a local Sozal override; home.esamay.live is never changed. */
export const PATCH = withApi(async (request: Request, ctx: Ctx) => {
  const auth = await requireMarketingWriter(request);
  if ("error" in auth) return auth.error;
  const body = await readJsonObject(request);
  if (!body) return jsonError("Send the changes as a JSON object.", 400);
  const parsed = parseMarketingInput(body);
  if (!parsed.ok) return jsonError(parsed.error, parsed.status);
  const id = decodeURIComponent((await ctx.params).id);
  const result = await updateMarketingItem(id, parsed.data, auth.principal.source === "token" ? auth.principal.userId ?? null : null);
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ item: result.item });
});

/** Delete a local item, or hide a feed item in Sozal. */
export const DELETE = withApi(async (request: Request, ctx: Ctx) => {
  const auth = await requireMarketingWriter(request);
  if ("error" in auth) return auth.error;
  const id = decodeURIComponent((await ctx.params).id);
  const result = await deleteMarketingItem(id, auth.principal.source === "token" ? auth.principal.userId ?? null : null);
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ id: result.id, deleted: result.deleted });
});

export const OPTIONS = corsPreflight;
