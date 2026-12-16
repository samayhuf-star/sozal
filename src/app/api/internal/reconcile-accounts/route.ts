import { NextResponse } from "next/server";

import { tokenOk } from "@/lib/provision";
import { reconcileSocialAccounts } from "@/lib/sync-accounts";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

function unauthorized() {
  return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
}

export const GET = withApi(async (request: Request) => {
  if (!(await tokenOk(request.headers.get("authorization")))) return unauthorized();
  const result = await reconcileSocialAccounts();
  return NextResponse.json(result);
});

export const POST = withApi(async (request: Request) => {
  if (!(await tokenOk(request.headers.get("authorization")))) return unauthorized();
  const result = await reconcileSocialAccounts();
  return NextResponse.json(result);
});
