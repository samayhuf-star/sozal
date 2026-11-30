import { NextResponse } from "next/server";

import { listProvisionedBrands, provisionBrand, tokenOk } from "@/lib/provision";

export const dynamic = "force-dynamic";

function unauthorized() {
  return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
}

export async function GET(request: Request) {
  if (!(await tokenOk(request.headers.get("authorization")))) return unauthorized();
  const brands = await listProvisionedBrands();
  return NextResponse.json({ ok: true, count: brands.length, brands });
}

export async function POST(request: Request) {
  if (!(await tokenOk(request.headers.get("authorization")))) return unauthorized();
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  const result = await provisionBrand({
    name: String(body.name ?? ""),
    timezone: typeof body.timezone === "string" ? body.timezone : undefined,
    logo: typeof body.logo === "string" ? body.logo : undefined,
    ownerEmail: typeof body.ownerEmail === "string" ? body.ownerEmail : undefined,
    memberEmails: Array.isArray(body.memberEmails) ? body.memberEmails.map(String) : undefined,
  });
  const { status, ...rest } = result;
  return NextResponse.json({ ok: status === 200, ...rest }, { status });
}
