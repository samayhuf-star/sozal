import { TIMEZONES } from "@/lib/time";

export const BRAND_NAME_MIN = 2;
export const BRAND_NAME_MAX = 80;
export const BRAND_DESCRIPTION_MAX = 500;
/** Stored logos are data URLs of at most ~300 KB of image data. */
export const BRAND_LOGO_MAX_CHARS = 420_000;
const LOGO_DATA_PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export interface BrandUpdateInput {
  name?: unknown;
  description?: unknown;
  timezone?: unknown;
  /** A data URL, an https image URL (fetched and stored by the server), or null / "" to remove the image. */
  logoUrl?: unknown;
}

export interface BrandUpdateData {
  name?: string;
  description?: string | null;
  timezone?: string;
  logoUrl?: string | null;
}

export type BrandUpdateResult =
  | { ok: true; data: BrandUpdateData; remoteLogoUrl?: string }
  | { ok: false; error: string };

/** Checks a logo that is already a data URL. Returns the cleaned value or an error message. */
export function validateLogoDataUrl(value: string): { ok: true; logoUrl: string } | { ok: false; error: string } {
  const trimmed = value.trim();
  if (!LOGO_DATA_PREFIX.test(trimmed)) return { ok: false, error: "Use a PNG, JPG, WEBP, or GIF image." };
  if (trimmed.length > BRAND_LOGO_MAX_CHARS) return { ok: false, error: "Image must be under 300 KB." };
  return { ok: true, logoUrl: trimmed };
}

export function cleanDescription(value: string): string | null {
  const text = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  return text ? text : null;
}

/** Validates a partial brand update. Fields left out stay unchanged. */
export function parseBrandUpdate(input: BrandUpdateInput): BrandUpdateResult {
  const data: BrandUpdateData = {};
  let remoteLogoUrl: string | undefined;

  if (input.name !== undefined) {
    if (typeof input.name !== "string") return { ok: false, error: "Enter a brand name." };
    const name = input.name.trim();
    if (name.length < BRAND_NAME_MIN) return { ok: false, error: "Enter a brand name." };
    if (name.length > BRAND_NAME_MAX) return { ok: false, error: `Use a brand name between ${BRAND_NAME_MIN} and ${BRAND_NAME_MAX} characters.` };
    data.name = name;
  }

  if (input.description !== undefined && input.description !== null) {
    if (typeof input.description !== "string") return { ok: false, error: "Description must be text." };
    const description = cleanDescription(input.description);
    if (description && description.length > BRAND_DESCRIPTION_MAX) {
      return { ok: false, error: `Keep the description under ${BRAND_DESCRIPTION_MAX} characters.` };
    }
    data.description = description;
  } else if (input.description === null) {
    data.description = null;
  }

  if (input.timezone !== undefined) {
    if (typeof input.timezone !== "string" || !TIMEZONES.includes(input.timezone as (typeof TIMEZONES)[number])) {
      return { ok: false, error: "Choose a timezone from the list." };
    }
    data.timezone = input.timezone;
  }

  if (input.logoUrl !== undefined) {
    if (input.logoUrl === null || input.logoUrl === "") {
      data.logoUrl = null;
    } else if (typeof input.logoUrl !== "string") {
      return { ok: false, error: "Use a PNG, JPG, WEBP, or GIF image." };
    } else {
      const value = input.logoUrl.trim();
      if (/^https:\/\//i.test(value)) {
        if (value.length > 2000) return { ok: false, error: "That image link is too long." };
        remoteLogoUrl = value;
      } else if (/^http:\/\//i.test(value)) {
        return { ok: false, error: "Use an https:// image link." };
      } else {
        const logo = validateLogoDataUrl(value);
        if (!logo.ok) return logo;
        data.logoUrl = logo.logoUrl;
      }
    }
  }

  if (Object.keys(data).length === 0 && !remoteLogoUrl) return { ok: false, error: "Nothing to update." };
  return { ok: true, data, remoteLogoUrl };
}

export function isPrivateAddress(address: string): boolean {
  const value = address.toLowerCase();
  if (value.includes(":")) {
    if (value === "::1" || value === "::") return true;
    if (value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80") || value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") || value.startsWith("feb")) return true;
    const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}
