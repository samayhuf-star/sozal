"use client";

/** Replaces the root layout when it fails, so it brings its own document and inline styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error && typeof error === "object" && "digest" in error && typeof (error as { digest?: unknown }).digest === "string" ? (error as { digest: string }).digest : null;
  const message = process.env.NODE_ENV !== "production" && error instanceof Error ? error.message : null;
  const button: React.CSSProperties = { height: 40, padding: "0 20px", borderRadius: 999, fontSize: 14, fontWeight: 500, cursor: "pointer", textDecoration: "none", display: "inline-flex", alignItems: "center" };
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif", background: "#faf8f5", color: "#1e1d1c", padding: 16 }}>
        <title>Something went wrong · Sozal</title>
        <div role="alert" style={{ maxWidth: 440, width: "100%", textAlign: "center", background: "#f1ede7", borderRadius: 24, padding: "40px 24px" }}>
          <h1 style={{ fontSize: 24, fontWeight: 400, margin: 0 }}>Something went wrong</h1>
          <p style={{ fontSize: 14, color: "#6b6660", margin: "8px 0 0" }}>Sozal couldn&apos;t load. It&apos;s usually temporary, so try again. Your posts and schedules are safe.</p>
          {message ? <p style={{ fontSize: 12, fontFamily: "monospace", color: "#6b6660", background: "#fff", borderRadius: 12, padding: "8px 12px", marginTop: 12, textAlign: "left", wordBreak: "break-word" }}>{message}</p> : null}
          {digest ? <p style={{ fontSize: 12, color: "#6b6660", marginTop: 12 }}>Reference: {digest}</p> : null}
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", marginTop: 24 }}>
            <button type="button" onClick={() => retry()} style={{ ...button, border: "none", background: "#1e1d1c", color: "#fff" }}>Try again</button>
            {/* A plain anchor: the app router may be what failed. */}
            <a href="/dashboard" style={{ ...button, border: "1px solid #ddd6cc", background: "#fff", color: "#1e1d1c" }}>Go to Queue</a>
          </div>
        </div>
      </body>
    </html>
  );
}
