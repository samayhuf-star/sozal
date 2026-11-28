import "server-only";

import { env } from "@/lib/env";
import { liveAdapter } from "@/lib/postforme/live";
import { mockAdapter } from "@/lib/postforme/mock";
import type { PostForMeAdapter } from "@/lib/postforme/types";

export function postForMe(): PostForMeAdapter {
  return env("POSTFORME_API_KEY") ? liveAdapter : mockAdapter;
}

export function postForMeMode() {
  return postForMe().mode;
}

export { PostForMeError, redactUpstream } from "@/lib/postforme/live";
