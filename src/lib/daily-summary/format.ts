/**
 * Daily posting summary email: pure helpers (window maths, settings parsing, HTML + text rendering).
 * No "server-only" and no database access so the module can be unit tested.
 */

export const SUMMARY_SETTING_KEYS = {
  enabled: "dailySummary.enabled",
  recipient: "dailySummary.recipient",
  /** Per-date send claim, "dailySummary.sent:YYYY-MM-DD" (BDT date). Makes the job idempotent. */
  sentPrefix: "dailySummary.sent:",
} as const;

export const SUMMARY_DEFAULT_RECIPIENT = "samayhuf@gmail.com";
export const SUMMARY_SEND_TIME_LABEL = "9:00 AM BDT";
export const SUMMARY_QUEUE = "daily-posting-summary";
/** 03:00 UTC = 9:00 AM BDT, 30 minutes after the 8:30 AM BDT (02:30 UTC) stats sync. */
export const SUMMARY_CRON = "0 3 * * *";
export const SUMMARY_TZ = "Asia/Dhaka";
export const BDT_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const QUEUE_URL = "https://sozal.pro/dashboard/queue";
export const POSTFORME_URL = "https://sozal.pro/admin/postforme";

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

export function isValidEmail(value: string) {
  const v = value.trim();
  return v.length <= 254 && EMAIL_RE.test(v);
}

/** Missing row means enabled (default on). Only an explicit "false"/"0" turns it off. */
export function parseEnabled(raw: string | null | undefined) {
  if (raw == null) return true;
  const v = raw.trim().toLowerCase();
  return !(v === "false" || v === "0");
}

export function parseRecipient(raw: string | null | undefined) {
  const v = raw?.trim();
  return v && isValidEmail(v) ? v : SUMMARY_DEFAULT_RECIPIENT;
}

export function summarySettingsFrom(rows: { enabled?: string | null; recipient?: string | null }) {
  return { enabled: parseEnabled(rows.enabled), recipient: parseRecipient(rows.recipient) };
}

export type SummaryWindow = { start: Date; end: Date; upcomingEnd: Date; bdtDate: string };

/** Last 24h ending at `now`, upcoming 24h after it, and the BDT calendar date of `now`. */
export function summaryWindow(now: Date): SummaryWindow {
  return {
    start: new Date(now.getTime() - DAY_MS),
    end: now,
    upcomingEnd: new Date(now.getTime() + DAY_MS),
    bdtDate: bdtDateKey(now),
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const bdt = (d: Date) => new Date(d.getTime() + BDT_OFFSET_MS);

/** YYYY-MM-DD in Asia/Dhaka (UTC+6, no DST). */
export function bdtDateKey(d: Date) {
  const b = bdt(d);
  return `${b.getUTCFullYear()}-${pad(b.getUTCMonth() + 1)}-${pad(b.getUTCDate())}`;
}

/** "18 Dec, 9:00 AM" in BDT. */
export function formatBdt(d: Date) {
  const b = bdt(d);
  const h = b.getUTCHours();
  return `${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}, ${h % 12 === 0 ? 12 : h % 12}:${pad(b.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`;
}

export function summarySubject(now: Date) {
  return `Sozal daily posting summary — ${bdtDateKey(now)}`;
}

export type SummaryPost = {
  brand: string;
  platform: string;
  account: string;
  title: string;
  status: "PUBLISHED" | "FAILED";
  error?: string | null;
  at: Date;
  url?: string | null;
  views?: number | null;
  likes?: number | null;
};
export type UpcomingPost = { brand: string; platform: string; account: string; title: string; at: Date };
export type BrandRow = { brand: string; published: number; failed: number; scheduled: number; accounts: number };
export type AttentionItem = { brand: string; text: string };

export type SummaryData = {
  generatedAt: Date;
  posts: SummaryPost[];
  upcoming: UpcomingPost[];
  brands: BrandRow[];
  attention: AttentionItem[];
};

export function computeKpis(data: SummaryData) {
  return {
    published: data.posts.filter((p) => p.status === "PUBLISHED").length,
    failed: data.posts.filter((p) => p.status === "FAILED").length,
    upcoming: data.upcoming.length,
    brands: new Set([...data.posts.map((p) => p.brand), ...data.upcoming.map((p) => p.brand)]).size,
  };
}

export function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Collapse whitespace and cut to `max` characters. */
export function snippet(value: string | null | undefined, max = 90) {
  const v = (value ?? "").replace(/\s+/g, " ").trim();
  if (!v) return "(no text)";
  return v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v;
}

/** Only http(s) links are ever put in an href. */
export function safeUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

const num = (n: number | null | undefined) => (n == null ? null : n.toLocaleString("en-US"));
function statsText(p: { views?: number | null; likes?: number | null }) {
  const parts = [p.views != null ? `${num(p.views)} views` : null, p.likes != null ? `${num(p.likes)} likes` : null].filter(Boolean);
  return parts.length ? parts.join(" / ") : "—";
}

const TH = "padding:8px 10px;text-align:left;font-size:12px;color:#475569;background:#f1f5f9;border-bottom:1px solid #e2e8f0;white-space:nowrap";
const TD = "padding:8px 10px;font-size:13px;color:#0f172a;border-bottom:1px solid #e2e8f0;vertical-align:top";

function table(headers: string[], rows: string[][]) {
  const head = headers.map((h) => `<th style="${TH}">${escapeHtml(h)}</th>`).join("");
  const body = rows.map((r) => `<tr>${r.map((c) => `<td style="${TD}">${c}</td>`).join("")}</tr>`).join("");
  return `<div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;min-width:560px;border:1px solid #e2e8f0"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function section(title: string, inner: string) {
  return `<h2 style="margin:24px 0 8px;font-size:16px;color:#0f172a">${escapeHtml(title)}</h2>${inner}`;
}

function kpiCell(label: string, value: number, color: string) {
  return `<td style="padding:6px"><div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;text-align:center;min-width:90px"><div style="font-size:24px;font-weight:700;color:${color}">${value}</div><div style="font-size:11px;color:#64748b">${escapeHtml(label)}</div></div></td>`;
}

const platformAccount = (p: { platform: string; account: string }) => `${escapeHtml(p.platform)}<br><span style="color:#64748b">${escapeHtml(p.account)}</span>`;

export function renderSummaryHtml(data: SummaryData) {
  const k = computeKpis(data);
  const dateLabel = bdtDateKey(data.generatedAt);

  const kpis = `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 -6px"><tr>${kpiCell("Total Published", k.published, "#15803d")}${kpiCell("Total Failed", k.failed, k.failed ? "#b91c1c" : "#0f172a")}${kpiCell("Upcoming Scheduled (next 24h)", k.upcoming, "#0f172a")}${kpiCell("Brands Covered", k.brands, "#0f172a")}</tr></table>`;

  const postsHtml = data.posts.length
    ? table(
        ["Brand", "Platform / Account", "Post Title / Snippet", "Status", "Time (BDT)", "Live Link", "Stats (Views / Likes)"],
        data.posts.map((p) => {
          const link = p.status === "PUBLISHED" ? safeUrl(p.url) : null;
          const status =
            p.status === "PUBLISHED"
              ? `<span style="color:#15803d;font-weight:600">Published</span>`
              : `<span style="color:#b91c1c;font-weight:600">Failed</span><br><span style="color:#b91c1c;font-size:12px">${escapeHtml(snippet(p.error || "No reason recorded", 160))}</span>`;
          return [
            escapeHtml(p.brand),
            platformAccount(p),
            escapeHtml(snippet(p.title)),
            status,
            escapeHtml(formatBdt(p.at)),
            link ? `<a href="${escapeHtml(link)}" style="color:#2563eb">View</a>` : "—",
            escapeHtml(statsText(p)),
          ];
        }),
      )
    : `<p style="margin:0;font-size:14px;color:#475569">No posts were published or failed in the last 24 hours.</p>`;

  const upcomingHtml = data.upcoming.length
    ? table(
        ["Brand", "Platform / Account", "Post Title / Snippet", "Time (BDT)"],
        data.upcoming.map((p) => [escapeHtml(p.brand), platformAccount(p), escapeHtml(snippet(p.title)), escapeHtml(formatBdt(p.at))]),
      )
    : `<p style="margin:0;font-size:14px;color:#475569">Nothing scheduled in the next 24 hours.</p>`;

  const brandsHtml = data.brands.length
    ? table(
        ["Brand", "Published 24h", "Failed", "Scheduled next 24h", "Connected accounts"],
        data.brands.map((b) => [escapeHtml(b.brand), String(b.published), String(b.failed), String(b.scheduled), String(b.accounts)]),
      )
    : "";

  const attentionHtml = data.attention.length
    ? `<ul style="margin:0;padding-left:18px;font-size:14px;color:#b91c1c">${data.attention.map((a) => `<li style="margin:4px 0"><strong>${escapeHtml(a.brand)}</strong>: ${escapeHtml(a.text)}</li>`).join("")}</ul>`
    : `<p style="margin:0;font-size:14px;color:#15803d">All good.</p>`;

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#ffffff;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"><div style="max-width:760px;margin:0 auto;padding:20px 16px"><h1 style="margin:0 0 4px;font-size:20px;color:#0f172a">Sozal daily posting summary</h1><p style="margin:0 0 16px;font-size:13px;color:#64748b">${escapeHtml(dateLabel)} (BDT) · last 24 hours up to ${escapeHtml(formatBdt(data.generatedAt))}</p>${kpis}${section("Posts in the last 24 hours", postsHtml)}${section("Upcoming scheduled (next 24 hours)", upcomingHtml)}${brandsHtml ? section("By brand", brandsHtml) : ""}${section("Needs attention", attentionHtml)}<p style="margin:24px 0 0;font-size:13px"><a href="${QUEUE_URL}" style="color:#2563eb">Open the queue</a> · <a href="${POSTFORME_URL}" style="color:#2563eb">Post for Me admin</a></p></div></body></html>`;
}

export function renderSummaryText(data: SummaryData) {
  const k = computeKpis(data);
  const L: string[] = [];
  L.push(`Sozal daily posting summary — ${bdtDateKey(data.generatedAt)} (BDT)`, "");
  L.push(`Total Published: ${k.published}`, `Total Failed: ${k.failed}`, `Upcoming Scheduled (next 24h): ${k.upcoming}`, `Brands Covered: ${k.brands}`, "");
  L.push("POSTS IN THE LAST 24 HOURS");
  if (!data.posts.length) L.push("No posts were published or failed in the last 24 hours.");
  for (const p of data.posts) {
    const status = p.status === "PUBLISHED" ? "Published" : `Failed (${snippet(p.error || "No reason recorded", 160)})`;
    const link = p.status === "PUBLISHED" ? safeUrl(p.url) : null;
    L.push(`- ${p.brand} | ${p.platform} / ${p.account} | ${snippet(p.title)} | ${status} | ${formatBdt(p.at)} | ${link ?? "no link"} | ${statsText(p)}`);
  }
  L.push("", "UPCOMING SCHEDULED (NEXT 24 HOURS)");
  if (!data.upcoming.length) L.push("Nothing scheduled in the next 24 hours.");
  for (const p of data.upcoming) L.push(`- ${p.brand} | ${p.platform} / ${p.account} | ${snippet(p.title)} | ${formatBdt(p.at)}`);
  if (data.brands.length) {
    L.push("", "BY BRAND (published 24h / failed / scheduled next 24h / connected accounts)");
    for (const b of data.brands) L.push(`- ${b.brand}: ${b.published} / ${b.failed} / ${b.scheduled} / ${b.accounts}`);
  }
  L.push("", "NEEDS ATTENTION");
  if (!data.attention.length) L.push("All good.");
  for (const a of data.attention) L.push(`- ${a.brand}: ${a.text}`);
  L.push("", `Queue: ${QUEUE_URL}`, `Post for Me admin: ${POSTFORME_URL}`);
  return L.join("\n");
}
