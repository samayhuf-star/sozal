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
          background: "linear-gradient(135deg, #F6F9FC 0%, #FFFFFF 55%, #FFEDD5 100%)",
          color: "#0A2540",
          padding: 72,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 28, fontWeight: 600, color: "#FF5A1F" }}>{APP_NAME}</div>
        <div style={{ display: "flex", fontSize: 68, fontWeight: 600, letterSpacing: -2, maxWidth: 900, lineHeight: 1.05 }}>
          {APP_TAGLINE}
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#425466" }}>From $9 or ₹799 a month. 7-day trial.</div>
      </div>
    ),
    size,
  );
}
