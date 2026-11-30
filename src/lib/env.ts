import { cachedSetting } from "@/lib/settings-cache";

export function env(name: string): string | undefined {
  const override = cachedSetting(name);
  if (override) return override;
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function appUrl() {
  const configured = env("APP_URL");
  if (configured) return configured.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production") return "https://sozal.pro";
  return "http://127.0.0.1:43123";
}

export function authSecret() {
  const secret = env("AUTH_SECRET");
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is required in production.");
  }
  return "dev-only-postly-secret";
}

export function adminEmails() {
  return (env("ADMIN_EMAILS") ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string) {
  return adminEmails().includes(email.trim().toLowerCase());
}
