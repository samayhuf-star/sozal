import type { ReactNode } from "react";

const PLATFORM_COLOR: Record<string, string> = {
  INSTAGRAM: "text-[#E4405F]",
  FACEBOOK: "text-[#1877F2]",
  X: "text-foreground",
  LINKEDIN: "text-[#0A66C2]",
  TIKTOK: "text-foreground",
  TIKTOK_BUSINESS: "text-foreground",
  YOUTUBE: "text-[#FF0000]",
  THREADS: "text-foreground",
  PINTEREST: "text-[#E60023]",
  BLUESKY: "text-[#1185FE]",
  QUORA: "text-[#B92B27]",
};

export function NetworkMark({
  platform,
  size = "md",
  tone = "color",
}: {
  platform: string;
  size?: "sm" | "md";
  tone?: "color" | "muted";
}) {
  const box = size === "sm" ? "size-5 rounded-md" : "size-8 rounded-lg";
  const icon = size === "sm" ? "size-3" : "size-4";
  const color = tone === "muted" ? "text-muted-foreground/35" : (PLATFORM_COLOR[platform] ?? "text-foreground");
  const background = tone === "muted" ? "bg-secondary/50" : "bg-card ring-1 ring-border ring-inset";
  return (
    <span className={`grid shrink-0 place-items-center ${background} ${color} ${box}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" className={icon} fill="currentColor">
        {paths[platform] ?? <circle cx="12" cy="12" r="6" />}
      </svg>
    </span>
  );
}

const paths: Record<string, ReactNode> = {
  INSTAGRAM: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.2" cy="6.8" r="1" />
    </>
  ),
  FACEBOOK: <path d="M14.2 20v-6.2h2.1l.3-2.4h-2.4V9.8c0-.7.2-1.2 1.2-1.2H16.7V6.4c-.3 0-1.1-.1-2.1-.1-2.1 0-3.5 1.3-3.5 3.6v2h-2.3v2.4h2.3V20h3.1z" />,
  X: <path d="M5 5.5h3.2l3.1 4.2L15.2 5.5H19l-5.2 6.4L19.2 18.5h-3.2l-3.4-4.6-3.9 4.6H5.2l5.6-6.6L5 5.5z" />,
  LINKEDIN: <path d="M6.7 9.2H4.2V19h2.5V9.2zM5.4 4.8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM19.8 19h-2.5v-5.1c0-1.4-.5-2.3-1.8-2.3-1 0-1.5.7-1.8 1.3-.1.2-.1.6-.1.9V19h-2.5s.1-8.7 0-9.8h2.5v1.5c.4-.6 1.2-1.7 2.9-1.7 2.1 0 3.3 1.4 3.3 4.1V19z" />,
  TIKTOK: <path d="M14.2 4.2c.4 2.4 1.8 3.8 4.1 4v2.2c-1.4.1-2.7-.3-4-1.2v5.6c0 3.4-2.5 5.8-5.7 5.8A5.5 5.5 0 0 1 3 15.1c0-3 2.4-5.4 5.6-5.4.3 0 .7 0 1 .1v2.4c-.3-.1-.6-.2-1-.2-1.7 0-3 1.3-3 3.1s1.3 3.1 3 3.1 2.9-1.4 2.9-3.2V4.2h2.7z" />,
  TIKTOK_BUSINESS: <path d="M14.2 4.2c.4 2.4 1.8 3.8 4.1 4v2.2c-1.4.1-2.7-.3-4-1.2v5.6c0 3.4-2.5 5.8-5.7 5.8A5.5 5.5 0 0 1 3 15.1c0-3 2.4-5.4 5.6-5.4.3 0 .7 0 1 .1v2.4c-.3-.1-.6-.2-1-.2-1.7 0-3 1.3-3 3.1s1.3 3.1 3 3.1 2.9-1.4 2.9-3.2V4.2h2.7z" />,
  YOUTUBE: <path d="M21.2 8.2a2.5 2.5 0 0 0-1.8-1.8C17.7 6 12 6 12 6s-5.7 0-7.4.4a2.5 2.5 0 0 0-1.8 1.8C2.4 9.9 2.4 12.5 2.4 12.5s0 2.6.4 4.3a2.5 2.5 0 0 0 1.8 1.8C6.3 19 12 19 12 19s5.7 0 7.4-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.7.4-4.3.4-4.3s0-2.6-.4-4.3zM10.2 15.4V9.6l5 2.9-5 2.9z" />,
  THREADS: <path d="M16.4 11.3c-.2-2.6-2-4.3-4.6-4.3-2.8 0-4.8 2.1-4.8 5.1 0 2.9 1.9 5 4.7 5 1.9 0 3.3-.7 4.2-2.1l-1.5-.9c-.6.9-1.5 1.4-2.6 1.4-1.6 0-2.7-1.2-2.8-2.9h7.2v-.3zm-7.1-.6c.2-1.5 1.2-2.5 2.6-2.5 1.5 0 2.4 1 2.5 2.5H9.3zm8.2 2.2c.2 2.8-1.4 6.1-5.6 6.1C7.4 19 4 16.2 4 12.1 4 8 7.3 5 11.7 5c4.1 0 6.8 2.6 7.2 6.4l-1.4 2.5z" />,
  PINTEREST: <path d="M12 3.2A8.8 8.8 0 0 0 7.6 19.4c-.1-.7-.2-1.8 0-2.6l1.6-6.7s-.4-.8-.4-2c0-1.9 1.1-3.3 2.5-3.3 1.2 0 1.7.9 1.7 1.9 0 1.2-.7 2.9-1.1 4.5-.3 1.3.7 2.4 2 2.4 2.3 0 3.9-3 3.9-6.5 0-2.7-1.8-4.7-5.1-4.7-3.7 0-6 2.8-6 5.8 0 1.1.3 1.8.8 2.4.2.2.3.3.2.6l-.3 1.1c-.1.3-.3.4-.6.3-1.6-.7-2.3-2.4-2.3-4.4 0-3.3 2.8-7.2 8.3-7.2 4.4 0 7.3 3.2 7.3 6.6 0 4.5-2.5 7.9-6.2 7.9-1.2 0-2.4-.7-2.8-1.4l-.8 2.9c-.3 1-1 2.2-1.5 3A8.8 8.8 0 1 0 12 3.2z" />,
  QUORA: (
    <>
      <circle cx="11.5" cy="11.5" r="6.2" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M12.6 14.4l2.2 2.6c.8 1 1.8 1.6 3.4 1.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  BLUESKY: <path d="M7.2 6.2c1.6 1.2 3.3 3.7 4.8 6.3 1.5-2.6 3.2-5.1 4.8-6.3 1.4-1.1 3.6-1.9 3.6.7 0 .5-.3 4.2-.5 4.8-.6 2.1-2.8 2.6-4.8 2.3 3.4.6 4.3 2.5 2.4 4.4-3.6 3.6-5.2-1.8-5.6-2.6-.1-.2-.1-.3-.2 0-.4.8-2 6.2-5.6 2.6-1.9-1.9-1-3.8 2.4-4.4-2 .3-4.2-.2-4.8-2.3-.2-.6-.5-4.3-.5-4.8 0-2.6 2.2-1.8 3.6-.7z" />,
};
