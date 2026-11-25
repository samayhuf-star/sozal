import { ImageResponse } from "next/og";

import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

export const alt = `${APP_NAME} — ${APP_TAGLINE}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#f7f7f8",
          color: "#141417",
          padding: 72,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 28, fontWeight: 600 }}>{APP_NAME}</div>
        <div style={{ display: "flex", fontSize: 68, fontWeight: 600, letterSpacing: -2, maxWidth: 900, lineHeight: 1.05 }}>
          {APP_TAGLINE}
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#555" }}>From $9 or ₹799 a month. 7-day trial.</div>
      </div>
    ),
    size,
  );
}
