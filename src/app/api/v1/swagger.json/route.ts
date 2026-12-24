import { corsPreflight } from "@/lib/api-auth";
import { openApiResponse } from "@/app/api/v1/openapi.json/route";

export const dynamic = "force-dynamic";

/** Same OpenAPI 3.1 spec as /api/v1/openapi.json, served directly (no redirect). */
export const GET = openApiResponse;

export const OPTIONS = corsPreflight;
