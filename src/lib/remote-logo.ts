import "server-only";

import { lookup } from "node:dns/promises";

import { isPrivateAddress, validateLogoDataUrl } from "@/lib/brand-edit";

const MAX_BYTES = 300 * 1024;
const TYPES = /^image\/(png|jpeg|jpg|webp|gif)$/i;

async function assertPublicHost(url: URL) {
  if (url.protocol !== "https:") throw new Error("Use an https:// image link.");
  if (url.port && url.port !== "443") throw new Error("That image link is not allowed.");
  const addresses = await lookup(url.hostname, { all: true });
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error("That image link is not allowed.");
  }
}

/** Downloads a public https image (max 300 KB, 3 redirects) and returns it as a validated data URL. */
export async function fetchLogoAsDataUrl(rawUrl: string): Promise<{ ok: true; logoUrl: string } | { ok: false; error: string }> {
  try {
    let url = new URL(rawUrl);
    for (let hop = 0; hop < 4; hop += 1) {
      await assertPublicHost(url);
      const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { accept: "image/*" } });
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get("location");
        if (!next || hop === 3) return { ok: false, error: "Could not load that image link." };
        url = new URL(next, url);
        continue;
      }
      if (!response.ok) return { ok: false, error: "Could not load that image link." };
      const type = (response.headers.get("content-type") ?? "").split(";")[0].trim();
      if (!TYPES.test(type)) return { ok: false, error: "That link is not a PNG, JPG, WEBP, or GIF image." };
      const declared = Number(response.headers.get("content-length") ?? 0);
      if (declared > MAX_BYTES) return { ok: false, error: "Image must be under 300 KB." };
      const reader = response.body?.getReader();
      if (!reader) return { ok: false, error: "Could not load that image link." };
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          await reader.cancel();
          return { ok: false, error: "Image must be under 300 KB." };
        }
        chunks.push(value);
      }
      const dataUrl = `data:${type.toLowerCase().replace("jpg", "jpeg")};base64,${Buffer.concat(chunks).toString("base64")}`;
      return validateLogoDataUrl(dataUrl);
    }
    return { ok: false, error: "Could not load that image link." };
  } catch (error) {
    return { ok: false, error: error instanceof Error && /allowed|https/.test(error.message) ? error.message : "Could not load that image link." };
  }
}
