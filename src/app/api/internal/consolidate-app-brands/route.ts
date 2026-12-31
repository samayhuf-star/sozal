import { apiError, withApi } from "@/lib/api-error";

/**
 * Switched off. It merged every brand outside a fixed list into one and deleted the rest, so any brand added since would
 * have been lost. The address stays and refuses, so an old script gets a clear answer.
 */
export const POST = withApi(async () => apiError("NOT_FOUND", "Brand consolidation has been removed.", null, 410));
