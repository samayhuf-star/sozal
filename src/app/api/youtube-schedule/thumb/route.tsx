import { ImageResponse } from "next/og";

export const runtime = "nodejs";

/**
 * 1280x720 YouTube title-card thumbnail drawn from the title, course and episode in the query string.
 * Public on purpose (YouTube and the publisher must fetch it); it only renders the text it is given.
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const raw = (url.searchParams.get("t") ?? "").slice(0, 120);
  const course = (url.searchParams.get("c") ?? "").slice(0, 60);
  const episode = (url.searchParams.get("e") ?? "").replace(/\D/g, "").slice(0, 4);
  const title = raw.replace(/^(ep|episode)\s*\d+\s*[:\-–—]\s*/i, "").replace(/^[^:#]+#\d+:\s*/, "").replace(/\s*\((ep|episode)\s*\d+\)$/i, "") || "New video";
  const size = title.length > 60 ? 64 : title.length > 40 ? 78 : 92;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "linear-gradient(135deg, #0A2540 0%, #12345C 55%, #FF5A1F 140%)", color: "#FFFFFF", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          {episode ? <div style={{ display: "flex", background: "#FF5A1F", color: "#FFFFFF", fontSize: 40, fontWeight: 800, padding: "10px 26px", borderRadius: 16 }}>EP {episode}</div> : null}
          {course ? <div style={{ display: "flex", fontSize: 36, fontWeight: 600, color: "#FFD7C2", textTransform: "uppercase", letterSpacing: 2 }}>{course}</div> : null}
        </div>
        <div style={{ display: "flex", fontSize: size, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2, maxWidth: 1100 }}>{title}</div>
        <div style={{ display: "flex", height: 12, width: 260, background: "#FF5A1F", borderRadius: 6 }} />
      </div>
    ),
    { width: 1280, height: 720, headers: { "Cache-Control": "public, max-age=86400, immutable" } },
  );
}
