/**
 * Catalogue of the public Sozal API (/api/v1). Shared by the OpenAPI spec and the
 * Settings -> API Integrations endpoint reference. Safe for client components (no server imports).
 */
export type ApiScope = "read" | "write" | "none";

export type ApiEndpointDoc = {
  group: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  scope: ApiScope;
  summary: string;
  /** Query string or JSON body used in the curl example. */
  example?: string;
  superadminOnly?: boolean;
};

export const API_BASE_URL = "https://sozal.pro/api/v1";

export const API_ENDPOINT_DOCS: ApiEndpointDoc[] = [
  { group: "Health & Spec", method: "GET", path: "/health", scope: "none", summary: "API availability; with a token, its scopes and accessible brand count." },
  { group: "Health & Spec", method: "GET", path: "/", scope: "none", summary: "Discovery index: base URL, auth, docs and OpenAPI links, and every endpoint." },
  { group: "Health & Spec", method: "GET", path: "/openapi.json", scope: "none", summary: "OpenAPI 3.1 spec for Swagger, Postman and other tools." },
  { group: "Health & Spec", method: "GET", path: "/me", scope: "read", summary: "Who the token belongs to and its scope." },

  { group: "Brands", method: "GET", path: "/brands", scope: "read", summary: "List the brands the token can reach." },
  { group: "Brands", method: "GET", path: "/brands/{id}", scope: "read", summary: "One brand with its connected accounts." },
  { group: "Brands", method: "PATCH", path: "/brands/{id}", scope: "write", summary: "Update a brand's name, description or timezone (brand admins only).", example: '{"name":"New name","description":"About the brand","timezone":"Asia/Dhaka"}' },

  { group: "Social Accounts", method: "GET", path: "/accounts", scope: "read", summary: "Connected social accounts. Filter by workspaceId and platform.", example: "?workspaceId=BRAND_ID&platform=YOUTUBE" },
  { group: "Social Accounts", method: "POST", path: "/accounts/sync", scope: "write", summary: "Sync a brand's connected accounts from Post for Me.", example: '{"brandId":"BRAND_ID"}' },
  { group: "Social Accounts", method: "POST", path: "/accounts/connect", scope: "write", summary: "Start connecting a social account to a brand.", example: '{"brandId":"BRAND_ID","platform":"instagram"}' },
  { group: "Social Accounts", method: "DELETE", path: "/accounts/{id}", scope: "write", summary: "Disconnect a social account." },

  { group: "Posts", method: "GET", path: "/posts", scope: "read", summary: "List posts. Filter by workspaceId, status, limit and offset.", example: "?status=SCHEDULED&limit=50&offset=0" },
  { group: "Posts", method: "POST", path: "/posts", scope: "write", summary: "Create a draft (default) or scheduled post. Personal tokens cannot publish now; YouTube posts still wait for Samay's approval.", example: '{"brandId":"BRAND_ID","caption":"Hello from the API","intent":"draft"}' },
  { group: "Posts", method: "GET", path: "/posts/{id}", scope: "read", summary: "One post with its targets and media." },
  { group: "Posts", method: "PATCH", path: "/posts/{id}", scope: "write", summary: "Edit a post's title, caption or media.", example: '{"caption":"Updated caption"}' },
  { group: "Posts", method: "DELETE", path: "/posts/{id}", scope: "write", summary: "Delete a draft, failed or not-yet-sent scheduled post. Needs ?confirm=DELETE.", example: "?confirm=DELETE" },
  { group: "Posts", method: "GET", path: "/posts/failed", scope: "read", summary: "Failed and partially published posts from the last 7 days. ?days=1..90, ?dismissed=1.", example: "?days=7" },
  { group: "Posts", method: "POST", path: "/posts/{id}/retry", scope: "write", summary: "Retry a failed or partially published post now. Only unsent targets are resent; the YouTube Approval Gate still applies." },
  { group: "Posts", method: "POST", path: "/posts/{id}/schedule", scope: "write", summary: "Schedule an existing post.", example: '{"scheduledAt":"2027-01-01T10:00:00Z"}' },
  { group: "Posts", method: "POST", path: "/posts/bulk", scope: "write", summary: "Bulk action on several posts." },
  { group: "Posts", method: "GET", path: "/schedule", scope: "read", summary: "Scheduled and publishing posts, soonest first." },

  { group: "Media", method: "GET", path: "/media", scope: "read", summary: "Media library items. Filter by workspaceId, type (IMAGE or VIDEO) and limit.", example: "?type=VIDEO&limit=20" },
  { group: "Media", method: "DELETE", path: "/media/{id}", scope: "write", summary: "Delete a media file and its stored data. 409 if a post still uses it." },
  { group: "Media", method: "POST", path: "/media", scope: "write", summary: "Upload media (multipart brandId + file, or JSON brandId + sourceUrl).", example: '{"brandId":"BRAND_ID","sourceUrl":"https://example.com/video.mp4"}' },

  { group: "Channels", method: "GET", path: "/channels", scope: "read", summary: "Connected and tracked YouTube channels. Add ?videos=1 for synced channel data.", example: "?videos=1" },

  { group: "Schedules", method: "GET", path: "/schedules/youtube", scope: "read", summary: "YouTube Schedule items with their approval status (PENDING, APPROVED, REMOVED).", example: "?days=30" },
  { group: "Schedules", method: "POST", path: "/schedules/youtube/decision", scope: "write", summary: "Approve, remove, reset, reschedule (bulk) or edit YouTube Schedule items. Admin tokens only. Same actions as the YouTube Schedule page.", example: '{"action":"approve","keys":["post:POST_ID"]}' },
  { group: "Schedules", method: "PATCH", path: "/schedules/youtube", scope: "write", summary: "Same as POST /schedules/youtube/decision (bulk actions).", example: '{"action":"reschedule","keys":["post:POST_ID"],"request":{"mode":"set","at":"2027-01-02T18:30"}}' },
  { group: "Schedules", method: "PATCH", path: "/schedules/youtube/{key}", scope: "write", summary: "Edit one item (title, description, hashtags, tags, thumbnailUrl, publishAt), or approve/remove/reset it with {action}. URL-encode the key.", example: '{"title":"New title","hashtags":["ai","shorts"]}' },
  { group: "Schedules", method: "GET", path: "/schedules/marketing", scope: "read", summary: "Content Marketing Schedule for the next 30 days (shared feed plus Sozal items and edits), with a flat items list." },
  { group: "Schedules", method: "POST", path: "/schedules/marketing", scope: "write", summary: "Create a Content Marketing Schedule item in Sozal. Admin tokens only.", example: '{"date":"2027-01-02","platform":"Quora","questionTitle":"How do I start?","scheduledAt":"2027-01-02T10:00:00+06:00"}' },
  { group: "Schedules", method: "GET", path: "/schedules/marketing/{id}", scope: "read", summary: "One Content Marketing Schedule item." },
  { group: "Schedules", method: "PATCH", path: "/schedules/marketing/{id}", scope: "write", summary: "Update or reschedule a Content Marketing Schedule item (feed items get a local Sozal override). Admin tokens only.", example: '{"scheduledAt":"2027-01-03T11:00:00+06:00","status":"Approved"}' },
  { group: "Schedules", method: "DELETE", path: "/schedules/marketing/{id}", scope: "write", summary: "Delete a Sozal item, or hide a feed item in Sozal. Admin tokens only." },

  { group: "Analytics", method: "GET", path: "/analytics", scope: "read", summary: "Brand, post and account analytics summary. Filter by workspaceId and days.", example: "?days=30" },

  { group: "Admin (superadmin keys only)", method: "GET", path: "/users", scope: "read", summary: "List users.", superadminOnly: true },
  { group: "Admin (superadmin keys only)", method: "POST", path: "/brands", scope: "write", summary: "Create a brand.", superadminOnly: true },
  { group: "Admin (superadmin keys only)", method: "DELETE", path: "/brands/{id}", scope: "write", summary: "Delete a brand.", superadminOnly: true },
];

export function curlExample(doc: ApiEndpointDoc) {
  const path = doc.path.replace("{id}", "ID").replace("{key}", "post%3APOST_ID");
  const isQuery = doc.example?.startsWith("?");
  const url = API_BASE_URL + path + (isQuery ? doc.example : "");
  const parts = ["curl -X " + doc.method, '"' + url + '"'];
  if (doc.scope !== "none") parts.push('-H "Authorization: Bearer YOUR_API_TOKEN"');
  if (doc.example && !isQuery) {
    parts.push('-H "Content-Type: application/json"');
    parts.push("-d '" + doc.example + "'");
  }
  return parts.join(" ");
}
