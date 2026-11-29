import { NextResponse } from "next/server";

import { tokenOk } from "@/lib/provision";
import { dumpWorkspaceBackup, switcherForEmail } from "@/lib/shared-app-brand";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!tokenOk(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const backup = await dumpWorkspaceBackup();
  const switcher = await switcherForEmail("samayhuf@gmail.com");
  return NextResponse.json({ ok: true, switcher, ...backup });
}
