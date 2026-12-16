import { NextResponse } from "next/server";

import { tokenOk } from "@/lib/provision";
import { dumpWorkspaceBackup, switcherForEmail } from "@/lib/shared-app-brand";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = withApi(async (request: Request) => {
  if (!(await tokenOk(request.headers.get("authorization")))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const backup = await dumpWorkspaceBackup();
    const switcher = await switcherForEmail("samayhuf@gmail.com");
    return NextResponse.json({ ok: true, switcher, ...backup });
  } catch (error) {
    const message = error instanceof Error ? error.message : "backup failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
});
