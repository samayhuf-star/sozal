import { NextResponse } from "next/server";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  return NextResponse.json({ ok: true });
});
