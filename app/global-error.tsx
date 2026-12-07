"use client";

// Replaces the root layout when it fails, so it brings its own document and styles (global CSS is not loaded here).
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return <html lang="en">
    <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", background: "Canvas", color: "CanvasText", colorScheme: "light dark" }}>
      <title>Something went wrong | Svakit</title>
      <main role="alert" style={{ maxWidth: "32rem", padding: "1.5rem", textAlign: "center" }}>
        <h1 style={{ fontSize: "1.75rem", margin: "0 0 0.5rem" }}>Something went wrong</h1>
        <p style={{ opacity: 0.75, lineHeight: 1.5 }}>Svakit couldn’t load. Your files never left this device.</p>
        <button type="button" onClick={() => retry()} style={{ marginTop: "1rem", minHeight: "2.75rem", padding: "0 1.25rem", borderRadius: "0.6rem", border: 0, background: "#1f5a47", color: "#fff", font: "inherit", fontWeight: 600, cursor: "pointer" }}>Try again</button>
      </main>
    </body>
  </html>;
}
