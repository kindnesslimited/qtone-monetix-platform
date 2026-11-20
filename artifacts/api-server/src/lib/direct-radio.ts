// Only a healthy, operator-configured HTTPS gateway can receive listener proofs.
let checkedAt = 0;
let ready = false;
export async function directRadioOrigin(options: { allowRedirect?: boolean } = {}): Promise<string | null> {
  // Server-side partner proxies consume MP3 bytes and deliberately reject
  // redirects. Preserve that contract even when the browser gateway is healthy.
  if (options.allowRedirect === false) return null;
  const configured = process.env.RADIO_DIRECT_ORIGIN;
  if (!configured) return null;
  let origin: URL;
  try { origin = new URL(configured); } catch { return null; }
  if (origin.protocol !== "https:" || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) return null;
  if (Date.now() - checkedAt > 10_000) {
    try {
      const response = await fetch(`${origin.origin}/health`, { signal: AbortSignal.timeout(3500), redirect: "error" });
      const body: unknown = await response.json();
      ready = response.ok && !!body && typeof body === "object" && "ready" in body && body.ready === true;
    } catch { ready = false; }
    checkedAt = Date.now();
  }
  return ready ? origin.origin : null;
}
