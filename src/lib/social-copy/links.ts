/**
 * Links in captions (pure, unit tested).
 * Instagram and TikTok show a caption URL as plain text: nobody can tap it. On those networks the URL is
 * swapped for "link in bio", which is the one place a viewer can tap. Other networks keep the caption as is.
 */
const UNTAPPABLE = new Set(["INSTAGRAM", "TIKTOK", "TIKTOK_BUSINESS"]);
// Trailing punctuation belongs to the sentence, not the address.
const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"']*[^\s<>"'.,;:!?)\]}…]/gi;
const BIO_PATTERN = /links?\s+(?:is\s+)?in\s+(?:the\s+|our\s+|my\s+)?bio/i;

export function captionLinksAreTappable(platform: string) {
  return !UNTAPPABLE.has(platform);
}

export function tappableCaption(platform: string, caption: string) {
  if (captionLinksAreTappable(platform) || caption.search(URL_PATTERN) === -1) return caption;
  let mentioned = BIO_PATTERN.test(caption);
  const lines: string[] = [];
  for (const line of caption.split("\n")) {
    if (line.search(URL_PATTERN) === -1) {
      lines.push(line);
      continue;
    }
    const next = line
      .replace(URL_PATTERN, () => {
        if (mentioned) return "";
        mentioned = true;
        return "link in bio 👆";
      })
      .replace(/\(\s*\)|\[\s*\]/g, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/ +([.,;!?])/g, "$1")
      .trim();
    // A label whose link was dropped ("Website:") says nothing on its own.
    if (!next || /^[^\p{L}\p{N}]*$/u.test(next) || /^[^:]{1,40}:$/.test(next)) continue;
    lines.push(next);
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
