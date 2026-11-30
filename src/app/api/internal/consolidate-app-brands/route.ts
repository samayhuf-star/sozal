import { NextResponse } from "next/server";

import { tokenOk } from "@/lib/provision";
import { consolidateAppBrands } from "@/lib/shared-app-brand";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CONFIRM = "klenzer-apps";

export async function POST(request: Request) {
  if (!(await tokenOk(request.headers.get("authorization")))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const dryRun = body.dryRun === true || new URL(request.url).searchParams.get("dryRun") === "1";
  if (!dryRun && body.confirm !== CONFIRM) {
    return NextResponse.json({ ok: false, error: "confirm must be klenzer-apps" }, { status: 400 });
  }
  const result = await consolidateAppBrands({ dryRun });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
