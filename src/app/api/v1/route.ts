import { API_CORS_HEADERS, corsPreflight, withCors } from "@/lib/api-auth";
import { API_BASE_URL, API_ENDPOINT_DOCS } from "@/lib/api-endpoints";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Public discovery index for the Sozal API. */
export async function GET() {
  return withCors(NextResponse.json(
    {
      ok: true,
      name: "Sozal API",
      version: "1.0.0",
      baseUrl: API_BASE_URL,
      openapiUrl: API_BASE_URL + "/openapi.json",
      docsUrl: "https://sozal.pro/docs",
      alternateOpenapiUrls: ["https://sozal.pro/openapi.json", "https://sozal.pro/api/openapi.json", "https://sozal.pro/swagger.json", API_BASE_URL + "/swagger.json"],
      auth: {
        type: "bearer",
        header: "Authorization: Bearer <token>",
        alternativeHeader: "X-API-Key: <token>",
        tokenPrefix: "szl_live_",
        scopes: ["read", "write"],
        createTokensAt: "https://sozal.pro/dashboard/settings#api-integrations",
      },
      cors: API_CORS_HEADERS["Access-Control-Allow-Origin"],
      endpoints: API_ENDPOINT_DOCS.map((doc) => ({
        method: doc.method,
        path: "/api/v1" + (doc.path === "/" ? "" : doc.path),
        scope: doc.scope === "none" ? "public" : doc.scope,
        group: doc.group,
        summary: doc.summary,
        ...(doc.superadminOnly ? { superadminOnly: true } : {}),
      })),
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  ));
}

export const OPTIONS = corsPreflight;
