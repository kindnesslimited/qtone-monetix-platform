import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { launchVideoBrowser } from "./remote-browser-capture";
import { BrowserVideoStream } from "./remote-browser-video";
import { isPublicIpAddress } from "./remote-browser-address";

const enabled = process.env.RUN_BROWSER_INTEGRATION === "1";
test("normal Chromium caching stays enabled without allowing private-network browsing", { skip: !enabled, timeout: 60_000 }, async () => {
  let hits = 0, assetHits = 0;
  const server = createServer((req, res) => {
    hits++;
    if (req.url === "/asset.svg") {
      assetHits++;
      res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" });
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="green"/></svg>');
    } else {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<!doctype html><title>Controlled cache fixture</title><body>Cache fixture</body>");
    }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}`;
  let browser: Awaited<ReturnType<typeof launchVideoBrowser>> | undefined;
  try {
    // Production policy: even direct/local numeric forms must go through the proxy.
    browser = await launchVideoBrowser("/repl/tools/bin/chromium", { width: 390, height: 700 }, isPublicIpAddress);
    const page = browser.context.pages().find(p => p !== browser!.capturePage)!;
    await page.goto(url, { timeout: 10_000 }).catch(() => undefined);
    await page.goto(`http://2130706433:${port}`, { timeout: 10_000 }).catch(() => undefined);
    assert.equal(hits, 0, "private requests must never reach the fixture server");
    await browser.cleanup();
    // Controlled test ONLY: permit the local fixture to measure Chromium caching.
    browser = await launchVideoBrowser("/repl/tools/bin/chromium", { width: 390, height: 700 }, () => true);
    const fixture = browser.context.pages().find(p => p !== browser!.capturePage)!;
    await fixture.goto(url);
    await fixture.evaluate(async () => {
      await (await fetch("/asset.svg")).text();
      await (await fetch("/asset.svg")).text();
    });
    assert.equal(assetHits, 1, "a fresh image should be downloaded once, then served from Chromium's cache");
  } finally {
    await browser?.cleanup();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("high-density phone capture preserves text and image detail without stretching", { skip: !enabled, timeout: 60_000 }, async () => {
  const browser = await launchVideoBrowser("/repl/tools/bin/chromium", { width: 390, height: 700 }, isPublicIpAddress);
  const directory = await mkdtemp(join(tmpdir(), "browser-clarity-"));
  const video = new BrowserVideoStream(browser.capturePage);
  try {
    const page = browser.context.pages().find(p => p !== browser.capturePage)!;
    const cdp = await browser.context.newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390, height: 700, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 700,
    });
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <style>body{margin:0;background:#124936;color:white;font:16px Arial}h1{font-size:24px}main{padding:12px}
      .grid{height:350px;background:repeating-conic-gradient(#fff 0% 25%,#093a7a 0% 50%) 0/16px 16px}
      </style><main><h1>Clear phone browsing</h1><p>ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789</p>
      <div class="grid"></div><p>Native 390 × 700 viewport · 2× pixels</p></main>`);
    // Playwright's screenshot helper resets CDP-only device emulation to the
    // context's original 1× density. Capture directly without changing it.
    const reference = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(join(directory, "reference.png"), Buffer.from(reference.data, "base64"));
    await video.bind();
    const chunks: Buffer[] = [];
    await video.start(page, ["video/webm;codecs=vp8,opus"], { width: 780, height: 1400 }, () => {}, bytes => chunks.push(bytes));
    await new Promise(resolve => setTimeout(resolve, 2000));
    await video.stop();
    const movie = join(directory, "capture.webm");
    await writeFile(movie, Buffer.concat(chunks));
    const decoded = join(directory, "decoded.png");
    const frame = spawnSync("ffmpeg", ["-v", "error", "-ss", "0.5", "-i", movie, "-frames:v", "1", decoded], { timeout: 10_000 });
    assert.equal(frame.status, 0, frame.stderr.toString());
    const dimensions = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
      "-of", "csv=p=0", movie], { timeout: 5000 });
    assert.equal(dimensions.stdout.toString().trim(), "780,1400");
    const comparison = spawnSync("ffmpeg", ["-hide_banner", "-i", join(directory, "reference.png"), "-i", decoded,
      "-lavfi", "ssim", "-f", "null", "-"], { timeout: 10_000, maxBuffer: 100_000 });
    assert.equal(comparison.status, 0, comparison.stderr.toString());
    const ssim = Number(comparison.stderr.toString().match(/All:([0-9.]+)/)?.[1]);
    if (ssim <= .97) {
      const evidence = join(process.cwd(), "../.local/payment-checks");
      await writeFile(join(evidence, "clarity-reference.png"), Buffer.from(reference.data, "base64"));
      const { readFile } = await import("node:fs/promises");
      await writeFile(join(evidence, "clarity-capture.png"), await readFile(decoded));
    }
    assert.ok(ssim > .97, `captured phone detail should closely match original pixels, SSIM=${ssim}`);
    console.log({ phoneCapture: "780x1400", ssim });
  } finally {
    await video.stop();
    await browser.cleanup();
    await rm(directory, { recursive: true, force: true });
  }
});
