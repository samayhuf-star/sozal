import { API_BASE_URL, API_ENDPOINT_DOCS, curlExample, type ApiEndpointDoc } from "@/lib/api-endpoints";

const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function exampleLine(doc: ApiEndpointDoc) {
  if (!doc.example) return "";
  return doc.example.startsWith("?")
    ? '<p style="margin:4px 0">Example query: <code>' + esc(doc.example) + "</code></p>"
    : '<p style="margin:4px 0">Example body: <code>' + esc(doc.example) + "</code></p>";
}

/** Public API documentation as plain HTML (no login), readable by people and bots. */
export function apiDocsHtml() {
  const groups = new Map<string, ApiEndpointDoc[]>();
  for (const doc of API_ENDPOINT_DOCS) groups.set(doc.group, [...(groups.get(doc.group) ?? []), doc]);
  const sections = [...groups.entries()]
    .map(([group, docs]) =>
      "<section><h3>" + esc(group) + "</h3>" +
      docs
        .map((doc) =>
          '<article style="border-top:1px solid #ddd;padding:10px 0"><div><strong>' + doc.method + "</strong> <code>/api/v1" + (doc.path === "/" ? "" : esc(doc.path)) + "</code> <small>(" +
          (doc.scope === "none" ? "public" : doc.scope + " scope") + (doc.superadminOnly ? ", superadmin keys only" : "") + ")</small></div>" +
          '<p style="margin:4px 0">' + esc(doc.summary) + "</p>" + exampleLine(doc) +
          '<pre style="overflow-x:auto;background:#f5f5f5;color:#111;padding:8px"><code>' + esc(curlExample(doc)) + "</code></pre></article>",
        )
        .join("") +
      "</section>",
    )
    .join("");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sozal API documentation</title></head>' +
    '<body><main style="max-width:960px;margin:0 auto;padding:32px 16px;font-family:system-ui,sans-serif;line-height:1.5">' +
    "<h1>Sozal API documentation</h1><p>The Sozal REST API lets external apps read and manage brands, posts, media, schedules and analytics on sozal.pro.</p>" +
    "<h2>Base URL</h2><pre><code>" + API_BASE_URL + "</code></pre>" +
    '<h2>Authentication</h2><p>Create an API token in Sozal under <a href="/dashboard/settings#api-integrations">Settings → API Integrations</a>. Tokens start with <code>szl_live_</code> and have <code>read</code> and/or <code>write</code> scopes, optionally limited to one brand.</p>' +
    "<pre><code>Authorization: Bearer YOUR_API_TOKEN\n# or\nX-API-Key: YOUR_API_TOKEN</code></pre>" +
    '<p>Machine-readable spec (OpenAPI 3.1): <a href="/openapi.json">/openapi.json</a> · <a href="/api/v1/openapi.json">/api/v1/openapi.json</a> · <a href="/api/openapi.json">/api/openapi.json</a> · <a href="/swagger.json">/swagger.json</a> · <a href="/api/v1/swagger.json">/api/v1/swagger.json</a>. Discovery index: <a href="/api/v1">/api/v1</a>.</p>' +
    '<p>All endpoints allow cross-origin requests (CORS). Errors are JSON, e.g. <code>{"ok":false,"error":"..."}</code>, with status 400, 401, 403, 404 or 409.</p>' +
    "<h2>Endpoints</h2>" + sections + "</main></body></html>";
}

export function apiDocsResponse() {
  return new Response(apiDocsHtml(), { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } });
}
