import { ImageResponse } from "next/og";

import { layoutThumb, THUMB_H, THUMB_LINE_HEIGHT, THUMB_MARGIN, THUMB_TRACKING, THUMB_W } from "@/lib/youtube/thumb-layout";

export const runtime = "nodejs";

/**
 * 1280x720 YouTube title-card thumbnail drawn from the title, course and episode in the query string.
 * Public on purpose (YouTube and the publisher must fetch it); it only renders the text it is given.
 * Text is laid out by `layoutThumb`, which wraps and shrinks it so it always sits inside the safe margins.
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const layout = layoutThumb({ title: (url.searchParams.get("t") ?? "").slice(0, 160), course: (url.searchParams.get("c") ?? "").slice(0, 80), episode: url.searchParams.get("e") });
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: THUMB_MARGIN, overflow: "hidden", background: "linear-gradient(135deg, #0A2540 0%, #12345C 55%, #FF5A1F 140%)", color: "#FFFFFF", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20, height: 84, overflow: "hidden" }}>
          {layout.episode ? <div style={{ display: "flex", flexShrink: 0, background: "#FF5A1F", color: "#FFFFFF", fontSize: 40, fontWeight: 800, padding: "10px 26px", borderRadius: 16, whiteSpace: "nowrap" }}>EP {layout.episode}</div> : null}
          {layout.course ? <div style={{ display: "flex", fontSize: layout.courseSize, fontWeight: 600, color: "#FFD7C2", letterSpacing: 2, whiteSpace: "nowrap" }}>{layout.course}</div> : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", overflow: "hidden", width: THUMB_W - 2 * THUMB_MARGIN }}>
          {layout.titleLines.map((line, index) => (
            <div key={index} style={{ display: "flex", fontSize: layout.titleSize, fontWeight: 800, lineHeight: THUMB_LINE_HEIGHT, letterSpacing: THUMB_TRACKING, whiteSpace: "nowrap" }}>{line}</div>
          ))}
        </div>
        <div style={{ display: "flex", height: 12, width: 260, background: "#FF5A1F", borderRadius: 6 }} />
      </div>
    ),
    { width: THUMB_W, height: THUMB_H, headers: { "Cache-Control": "public, max-age=86400, immutable" } },
  );
}
