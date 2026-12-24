import { NextResponse } from "next/server";

import { API_CORS_HEADERS, corsPreflight } from "@/lib/api-auth";
import { API_BASE_URL, API_ENDPOINT_DOCS } from "@/lib/api-endpoints";

export const dynamic = "force-dynamic";

const brandParam = { name: "workspaceId", in: "query", schema: { type: "string" }, description: "Limit to one brand (alias: brandId)." };
const idParam = { name: "id", in: "path", required: true, schema: { type: "string" } };

const extraParams: Record<string, unknown[]> = {
  "GET /posts": [brandParam, { name: "status", in: "query", schema: { type: "string", enum: ["DRAFT", "SCHEDULED", "PUBLISHING", "PUBLISHED", "FAILED", "PARTIAL"] } }, { name: "limit", in: "query", schema: { type: "integer", default: 50, maximum: 200 } }, { name: "offset", in: "query", schema: { type: "integer", default: 0 } }],
  "GET /accounts": [brandParam, { name: "platform", in: "query", schema: { type: "string" } }],
  "GET /media": [brandParam, { name: "type", in: "query", schema: { type: "string", enum: ["IMAGE", "VIDEO"] } }, { name: "limit", in: "query", schema: { type: "integer", default: 100, maximum: 200 } }],
  "GET /channels": [brandParam, { name: "videos", in: "query", schema: { type: "string", enum: ["1"] } }],
  "GET /schedules/youtube": [brandParam, { name: "days", in: "query", schema: { type: "integer", default: 30, maximum: 60 } }, { name: "decision", in: "query", schema: { type: "string", enum: ["PENDING", "APPROVED", "REMOVED"] } }],
  "GET /analytics": [brandParam, { name: "days", in: "query", schema: { type: "integer", default: 30, maximum: 365 } }],
  "GET /brands": [brandParam],
  "GET /schedule": [brandParam],
  "PATCH /schedules/youtube/{key}": [{ name: "key", in: "path", required: true, schema: { type: "string" }, description: "Item key, e.g. post:<id> or feed:<course>:<n>, URL-encoded." }],
  "DELETE /posts/{id}": [idParam, { name: "confirm", in: "query", required: true, schema: { type: "string", enum: ["DELETE"] } }],
};

const bodies: Record<string, unknown> = {
  "POST /posts": { type: "object", required: ["brandId"], properties: { brandId: { type: "string" }, title: { type: "string" }, caption: { type: "string" }, intent: { type: "string", enum: ["draft", "schedule"], default: "draft" }, scheduledAt: { type: "string", format: "date-time" }, scheduledLocal: { type: "string" }, timezone: { type: "string" }, accountIds: { type: "array", items: { type: "string" } }, mediaIds: { type: "array", items: { type: "string" } } } },
  "PATCH /posts/{id}": { type: "object", properties: { title: { type: ["string", "null"] }, caption: { type: "string" }, mediaIds: { type: "array", items: { type: "string" } } } },
  "PATCH /brands/{id}": { type: "object", properties: { name: { type: "string" }, description: { type: ["string", "null"] }, timezone: { type: "string" } } },
  "POST /posts/{id}/schedule": { type: "object", properties: { scheduledAt: { type: "string", format: "date-time" }, scheduledLocal: { type: "string" }, timezone: { type: "string" } } },
};

/** Public OpenAPI 3.1 description of the Sozal API. Contains no secrets. */
export async function openApiResponse() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const doc of API_ENDPOINT_DOCS) {
    const key = doc.method + " " + doc.path;
    const params = extraParams[key] ?? (doc.path.includes("{id}") ? [idParam] : []);
    paths[doc.path] ??= {};
    paths[doc.path][doc.method.toLowerCase()] = {
      tags: [doc.group],
      summary: doc.summary,
      operationId: (doc.method.toLowerCase() + doc.path.replace(/[^a-zA-Z0-9]+/g, "_")).replace(/_+$/, ""),
      ...(doc.scope === "none" ? { security: [] } : { security: [{ bearerAuth: [] }, { apiKeyHeader: [] }], "x-required-scope": doc.scope }),
      ...(doc.superadminOnly ? { "x-superadmin-only": true } : {}),
      ...(params.length ? { parameters: params } : {}),
      ...(bodies[key] ? { requestBody: { required: true, content: { "application/json": { schema: bodies[key] } } } } : {}),
      responses: {
        "200": { description: "Success", content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" } }, additionalProperties: true } } } },
        ...(doc.scope === "none" ? {} : { "401": { description: "Missing, invalid, revoked or expired token" }, "403": { description: "Token lacks the required scope or brand access" } }),
        "400": { description: "Invalid request" },
        "404": { description: "Not found" },
      },
    };
  }
  return NextResponse.json(
    {
      openapi: "3.1.0",
      info: {
        title: "Sozal API",
        version: "1.0.0",
        description: "Public REST API for Sozal (sozal.pro). Create a personal API token in Sozal under Settings -> API Integrations and send it as Authorization: Bearer <token> (or X-API-Key). Tokens have read and/or write scopes and can be limited to one brand. YouTube posts created through the API still wait for approval on the YouTube Schedule.",
      },
      servers: [{ url: API_BASE_URL }],
      tags: [...new Set(API_ENDPOINT_DOCS.map((d) => d.group))].map((name) => ({ name })),
      components: {
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer", description: "Personal API token (szl_live_...) created in Settings -> API Integrations." },
          apiKeyHeader: { type: "apiKey", in: "header", name: "X-API-Key" },
        },
      },
      security: [{ bearerAuth: [] }],
      paths,
    },
    { headers: { ...API_CORS_HEADERS, "Cache-Control": "public, max-age=300" } },
  );
}

export const GET = openApiResponse;

export const OPTIONS = corsPreflight;
