/** What a draft made from a clip should carry (pure, unit tested). */
import { withHashtags } from "@/lib/social-copy/platform";
import type { CopyInput, SocialCopy } from "@/lib/social-copy/generate";

type Clip = { title?: string | null; description?: string | null } | null | undefined;

export function clipCopyInput(brand: CopyInput["brand"], clip: Clip, filename?: string): CopyInput {
  return { brand, clip: clip ?? null, title: clip?.title ?? null, mediaFilenames: filename ? [filename] : [] };
}

/** Title stays the clip's title; the caption becomes the description plus 7-8 hashtags. */
export function clipDraftFields(clip: Clip, copy: SocialCopy) {
  return { title: clip?.title ?? null, caption: withHashtags(copy.description, copy.hashtags) };
}
