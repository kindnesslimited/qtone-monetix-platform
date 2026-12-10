import { createHash } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { createBrowserProxy } from "./remote-browser-proxy";
import { removeClosedBrowserDirectory } from "./browser-resource-cleanup";
import { BROWSER_BACKING_SCALE } from "./browser-render-density";

export async function launchVideoBrowser(
  executablePath: string, viewport: { width: number; height: number }, isPublic: (ip: string) => boolean,
) {
  const extension = [
    fileURLToPath(new URL("./browser-extension", import.meta.url)),
    resolve("browser-extension"), resolve("artifacts/api-server/browser-extension"),
    resolve("../artifacts/api-server/browser-extension"),
  ].find(path => existsSync(resolve(path, "manifest.json")));
  if (!extension) throw new Error("Browser video extension is missing");
  const extensionId = createHash("sha256").update(extension).digest("hex").slice(0, 32)
    .replace(/[a-f0-9]/g, value => String.fromCharCode(97 + parseInt(value, 16)));
  const directory = await mkdtemp("/tmp/qtone-private-browser-");
  const proxy = await createBrowserProxy(isPublic);
  let context: BrowserContext | undefined;
  try {
    const env: Record<string, string> = { HOME: directory, TMPDIR: "/tmp" };
    for (const key of ["PATH", "LANG", "LC_ALL", "TZ", "SSL_CERT_FILE", "SSL_CERT_DIR", "NIX_SSL_CERT_FILE", "FONTCONFIG_FILE", "FONTCONFIG_PATH", "LD_LIBRARY_PATH"]) {
      if (process.env[key]) env[key] = process.env[key]!;
    }
    context = await chromium.launchPersistentContext(directory, {
      executablePath, headless: true, chromiumSandbox: true, env, viewport, acceptDownloads: true,
      isMobile: viewport.width <= 600, hasTouch: true,
      // Playwright proxy credentials enable Fetch interception, which disables
      // Chromium's cache. The private extension handles this proxy challenge
      // instead, including pop-ups and workers, without intercepting page data.
      proxy: { server: proxy.settings.server, bypass: proxy.settings.bypass },
      ignoreDefaultArgs: ["--disable-extensions", "--mute-audio"],
      args: ["--disable-dev-shm-usage", "--disable-quic",
        // Tab capture uses the compositor's backing pixels, not just CDP's
        // emulated CSS scale. Give phone text a real high-density backing store.
        `--force-device-scale-factor=${BROWSER_BACKING_SCALE}`,
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
        `--allowlisted-extension-id=${extensionId}`, "--auto-accept-this-tab-capture",
        "--autoplay-policy=no-user-gesture-required"],
      timeout: 25_000,
    });
    const capturePage = await context.newPage();
    await capturePage.goto(`chrome-extension://${extensionId}/capture.html`, { timeout: 15_000 });
    const configured = await capturePage.evaluate(async settings => {
      const chrome = (globalThis as any).chrome;
      return chrome.runtime.sendMessage({ type: "configure-private-proxy", ...settings });
    }, { host: "127.0.0.1", port: Number(new URL(proxy.settings.server).port),
      username: proxy.settings.username, password: proxy.settings.password });
    if (!configured?.configured) throw new Error("Private browser proxy authentication is unavailable");
    return {
      context, capturePage,
      cleanup: async () => {
        await context?.close().catch(() => undefined);
        proxy.close();
        await removeClosedBrowserDirectory(directory);
      },
    };
  } catch (error) {
    await context?.close().catch(() => undefined);
    proxy.close();
    await removeClosedBrowserDirectory(directory);
    throw error;
  }
}

export const VIDEO_MIME_TYPES = [
  'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.42001E,mp4a.40.2',
];

export async function startTabVideo(
  control: Page, page: Page, options: { mimeTypes: string[]; width: number; height: number; generation?: number },
) {
  await page.bringToFront();
  await page.keyboard.down("Control");
  await page.keyboard.down("Shift");
  await page.keyboard.press("KeyY");
  await page.keyboard.up("Shift");
  await page.keyboard.up("Control");
  return control.evaluate(async settings => {
    return (globalThis as any).startVideo(settings) as Promise<{ mimeType: string; width: number; height: number }>;
  }, { ...options, bitsPerSecond: Math.min(32_000_000, Math.max(4_000_000, options.width * options.height * 7)) });
}

export async function stopTabVideo(control: Page): Promise<void> {
  if (!control.isClosed()) await control.evaluate(() => (globalThis as any).stopVideo()).catch(() => undefined);
}
