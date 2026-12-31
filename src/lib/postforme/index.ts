import "server-only";

import { env } from "@/lib/env";
import { liveAdapter } from "@/lib/postforme/live";
import { mockAdapter } from "@/lib/postforme/mock";
import { withPostingLimits } from "@/lib/posting-limits/guard";
import type { PostForMeAdapter } from "@/lib/postforme/types";

const guardedLive = withPostingLimits(liveAdapter);
const guardedMock = withPostingLimits(mockAdapter);

export function postForMe(): PostForMeAdapter {
  // Every adapter handed out is wrapped, so createPost cannot be reached without the posting limits check.
  return env("POSTFORME_API_KEY") ? guardedLive : guardedMock;
}

export function postForMeMode() {
  return postForMe().mode;
}

export { PostForMeError, redactUpstream } from "@/lib/postforme/live";
