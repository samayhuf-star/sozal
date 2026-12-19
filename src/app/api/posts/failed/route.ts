import { NextResponse } from "next/server";

import {
  deleteFailedPost,
  dismissAllFailedPosts,
  dismissFailedPost,
  moveFailedPostToDraft,
  rescheduleFailedPost,
  restoreFailedPost,
  retryAllFailedPosts,
  retryFailedPost,
  type RescheduleChoice,
} from "@/actions/failed-posts";
import { getCurrentUser, isSameOriginRequest } from "@/lib/auth";
import { failedScope, listFailedPosts } from "@/lib/failed-posts";

export const dynamic = "force-dynamic";

/** GET /api/posts/failed?dismissed=1 — failed/partial posts of the last 7 days in the current brand scope. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: { code: "UNAUTHENTICATED", message: "Sign in first." } }, { status: 401 });
  const includeDismissed = new URL(request.url).searchParams.get("dismissed") === "1";
  const scope = await failedScope(user.id);
  const result = await listFailedPosts(scope, { includeDismissed });
  return NextResponse.json({ ok: true, ...result });
}

/**
 * POST /api/posts/failed { action, postId?, choice? }
 * action: dismiss | restore | dismiss_all | retry | retry_all | reschedule | draft | delete
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: { code: "FORBIDDEN", message: "Cross-site request blocked." } }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: { code: "UNAUTHENTICATED", message: "Sign in first." } }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { action?: string; postId?: string; choice?: RescheduleChoice };
  const postId = String(body.postId ?? "");
  let result: { ok: boolean; error?: unknown };
  switch (body.action) {
    case "dismiss":
      result = await dismissFailedPost(postId);
      break;
    case "restore":
      result = await restoreFailedPost(postId);
      break;
    case "dismiss_all":
      result = await dismissAllFailedPosts();
      break;
    case "retry":
      result = await retryFailedPost(postId);
      break;
    case "retry_all":
      result = await retryAllFailedPosts();
      break;
    case "reschedule":
      result = await rescheduleFailedPost(postId, body.choice ?? { preset: "1h" });
      break;
    case "draft":
      result = await moveFailedPostToDraft(postId);
      break;
    case "delete":
      result = await deleteFailedPost(postId);
      break;
    default:
      return NextResponse.json({ error: { code: "VALIDATION", message: "Unknown action." } }, { status: 400 });
  }
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
