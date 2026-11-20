import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { once } from "node:events";
import { WebSocket } from "ws";
import { cgroupMemoryHeadroom } from "./remote-browser-capacity";
import { StartQtoneRemoteBrowserSessionResponse } from "@workspace/api-zod";
import {
  closeRemoteBrowserSession,
  getRemoteBrowserViewerHtml,
  handleRemoteBrowserWebSocketUpgrade,
  isPublicIpAddress,
  normalizeNavigationAddress,
  REMOTE_BROWSER_MAX_CONCURRENT_SESSIONS,
  remoteBrowserCapacity,
  REMOTE_BROWSER_IDLE_TIMEOUT_MS,
  remoteBrowserViewerCookieName,
  remoteBrowserViewerCookiePath,
  startRemoteBrowserSession,
  validateRemoteBrowserAddress,
} from "./remote-browser-replit";

test("Replit Chromium browser uses a long idle timeout instead of a two-minute session cap", () => {
  assert.equal(REMOTE_BROWSER_IDLE_TIMEOUT_MS, 30 * 60_000);
  assert.ok(REMOTE_BROWSER_MAX_CONCURRENT_SESSIONS >= 1);
});

test("browser capacity reserves API memory and grows within safe bounds", () => {
  assert.equal(remoteBrowserCapacity(2 * 1024 ** 3), 1);
  assert.equal(remoteBrowserCapacity(4 * 1024 ** 3), 2);
  assert.equal(remoteBrowserCapacity(8 * 1024 ** 3), 6);
  assert.equal(remoteBrowserCapacity(128 * 1024 ** 3), 126);
});

test("browser admission uses the container's actual remaining memory", () => {
  assert.equal(cgroupMemoryHeadroom("8589934592", "6442450944"), 2 * 1024 ** 3);
  assert.equal(cgroupMemoryHeadroom("1024", "2048"), 0);
  assert.equal(cgroupMemoryHeadroom("max", "1024"), null);
  assert.equal(cgroupMemoryHeadroom("invalid", "1024"), null);
});

test("browser access cookies are unique and scoped to the session route", () => {
  const sessionId = "123e4567-e89b-42d3-a456-426614174000";
  assert.equal(remoteBrowserViewerCookieName(sessionId), "replit_browser_123e4567e89b42d3a456426614174000");
  assert.equal(remoteBrowserViewerCookiePath(sessionId), `/api/qtone/social-browser/sessions/${sessionId}`);
});

test("browser address bar opens URLs and treats plain text as a search", () => {
  assert.equal(normalizeNavigationAddress("https://www.instagram.com/"), "https://www.instagram.com/");
  assert.equal(normalizeNavigationAddress("www.youtube.com"), "https://www.youtube.com/");
  assert.match(normalizeNavigationAddress("search for creators") ?? "", /^https:\/\/www\.google\.com\/search\?q=/);
  for (const address of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "user:pass@example.com"]) {
    assert.equal(normalizeNavigationAddress(address), null);
  }
});

test("public address validation rejects private and reserved IPv4 ranges", () => {
  for (const address of [
    "0.0.0.1", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254",
    "172.16.0.1", "172.31.255.255", "192.168.1.1", "192.0.2.2",
    "198.51.100.3", "203.0.113.9", "224.0.0.1",
  ]) {
    assert.equal(isPublicIpAddress(address), false, `${address} must be blocked`);
  }
  assert.equal(isPublicIpAddress("1.1.1.1"), true);
  assert.equal(isPublicIpAddress("8.8.8.8"), true);
});

test("public address validation rejects local IPv6 and accepts a public IPv6", () => {
  for (const address of ["::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1"]) {
    assert.equal(isPublicIpAddress(address), false, `${address} must be blocked`);
  }
  assert.equal(isPublicIpAddress("2001:4860:4860::8888"), true);
});

test("remote browser URLs accept regular web addresses but reject local and credential URLs", () => {
  assert.equal(validateRemoteBrowserAddress("https://www.instagram.com/alynsano/"), "https://www.instagram.com/alynsano/");
  assert.equal(validateRemoteBrowserAddress("https://x.com/another_creator"), "https://x.com/another_creator");
  assert.equal(validateRemoteBrowserAddress("https://twitter.com/another_creator"), "https://twitter.com/another_creator");
  assert.equal(validateRemoteBrowserAddress("http://example.org/path"), "http://example.org/path");
  for (const address of [
    "javascript:alert(1)", "file:///etc/passwd", "http://localhost/",
    "http://127.0.0.1/", "http://192.168.1.1/", "https://user:password@example.org/",
    "http://service.internal/", `https://example.org/${"x".repeat(2050)}`,
  ]) {
    assert.equal(validateRemoteBrowserAddress(address), null, `${address.slice(0, 100)} must be rejected`);
  }
});

test("Replit Chromium opens a real page and streams it to the authenticated viewer", {
  skip: process.env["RUN_BROWSER_INTEGRATION"] !== "1",
  timeout: 120_000,
}, async () => {
  const server = createServer();
  server.on("upgrade", (req, socket, head) => {
    void handleRemoteBrowserWebSocketUpgrade(req, socket, head).then(handled => {
      if (!handled && !socket.destroyed) socket.destroy();
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const appOrigin = `http://127.0.0.1:${address.port}`;
  let sessionId: string | undefined;
  let secondSessionId: string | undefined;
  const ownerId = `browser-integration-${Date.now()}`;
  const secondOwnerId = `${ownerId}-second`;
  let viewer: WebSocket | undefined;
  let secondViewer: WebSocket | undefined;
  try {
    const created = await startRemoteBrowserSession(ownerId, "https://www.google.com", { width: 640, height: 800 }, appOrigin);
    assert.equal(StartQtoneRemoteBrowserSessionResponse.safeParse(created.session).success, true, "the session must satisfy the actual HTTP response contract");
    sessionId = created.session.sessionId;
    const cookieName = remoteBrowserViewerCookieName(sessionId);
    const cookie = `${cookieName}=${encodeURIComponent(created.viewerToken)}`;
    const html = await getRemoteBrowserViewerHtml(sessionId, cookie, ownerId);
    assert.ok(html?.includes("Live Chromium video"));
    assert.ok(html?.includes("Address or search"));
    assert.ok(html?.includes("ResizeObserver"));
    assert.ok(html?.includes("Type into webpage"));
    assert.equal(await getRemoteBrowserViewerHtml(sessionId, undefined, ownerId), null);
    assert.equal(await getRemoteBrowserViewerHtml(sessionId, cookie, secondOwnerId), null);
    const ticket = html?.match(/ticket="([A-Za-z0-9_-]+)"/)?.[1];
    assert.ok(ticket);

    const socketUrl = `ws://127.0.0.1:${address.port}/api/qtone/social-browser/sessions/${sessionId}/ws`;
    const denied = new WebSocket(socketUrl, { headers: { Origin: appOrigin } });
    const deniedResponse = await new Promise<number>((resolve, reject) => {
      denied.once("unexpected-response", (_request, response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      denied.once("error", reject);
    });
    assert.equal(deniedResponse, 403);
    denied.terminate();

    viewer = new WebSocket(socketUrl, ["qtone-video", ticket], {
      headers: { Origin: appOrigin, Cookie: cookie },
    });
    await once(viewer, "open");
    const framePromise = new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const timer = setTimeout(() => reject(new Error("No Chromium video arrived.")), 20_000);
      viewer?.on("message", (data, isBinary) => {
        if (!isBinary) return;
        chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
        if (chunks.reduce((sum, chunk) => sum + chunk.length, 0) > 1000) { clearTimeout(timer); resolve(Buffer.concat(chunks)); }
      });
      viewer?.once("error", error => {
        clearTimeout(timer);
        reject(error);
      });
    });
    viewer.send(JSON.stringify({ type: "stream", width: 640, height: 800, pixelRatio: 1, mimeTypes: ["video/webm;codecs=vp8,opus"] }));
    const frame = await framePromise;
    assert.equal(frame.subarray(0, 4).toString("hex"), "1a45dfa3", "the stream must be encoded WebM, not JPEG screenshots");

    const nextUrl = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Browser navigation did not update the address bar.")), 15_000);
      viewer?.on("message", (data, isBinary) => {
        if (isBinary) return;
        try {
          const message = JSON.parse(data.toString()) as { type?: string; url?: string };
          if (message.type === "state" && message.url?.includes("example.com")) {
            clearTimeout(timer);
            resolve(message.url);
          }
        } catch { /* ignore non-JSON control messages */ }
      });
    });
    viewer.send(JSON.stringify({ type: "navigate", value: "https://example.com" }));
    assert.match(await nextUrl, /^https:\/\/example\.com\/?/);
    if (REMOTE_BROWSER_MAX_CONCURRENT_SESSIONS >= 2) {
      const second = await startRemoteBrowserSession(secondOwnerId, "https://example.com", { width: 390, height: 700 }, appOrigin);
      secondSessionId = second.session.sessionId;
      assert.notEqual(secondSessionId, sessionId);
      assert.equal(await getRemoteBrowserViewerHtml(secondSessionId, cookie, secondOwnerId), null, "another visitor's viewer token must not work");
      await closeRemoteBrowserSession(ownerId, sessionId);
      sessionId = undefined;
      const secondCookie = `${remoteBrowserViewerCookieName(secondSessionId)}=${second.viewerToken}`;
      const secondHtml = await getRemoteBrowserViewerHtml(secondSessionId, secondCookie, secondOwnerId);
      const secondTicket = secondHtml?.match(/ticket="([A-Za-z0-9_-]+)"/)?.[1];
      assert.ok(secondTicket);
      secondViewer = new WebSocket(`ws://127.0.0.1:${address.port}/api/qtone/social-browser/sessions/${secondSessionId}/ws`, ["qtone-video", secondTicket], {
        headers: { Origin: appOrigin, Cookie: secondCookie },
      });
      await once(secondViewer, "open");
      const isolatedFramePromise = new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        const timer = setTimeout(() => reject(new Error("Closing one visitor stopped another visitor's browser.")), 12_000);
        secondViewer?.on("message", (data, isBinary) => {
          if (!isBinary) return;
          chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
          if (chunks.reduce((sum, chunk) => sum + chunk.length, 0) > 1000) { clearTimeout(timer); resolve(Buffer.concat(chunks)); }
        });
      });
      secondViewer.send(JSON.stringify({ type: "stream", width: 360, height: 560, pixelRatio: 1, mimeTypes: ["video/webm;codecs=vp8,opus"] }));
      const isolatedFrame = await isolatedFramePromise;
      assert.ok(isolatedFrame.length > 1000);
    }
  } finally {
    viewer?.close();
    secondViewer?.close();
    if (sessionId) await closeRemoteBrowserSession(ownerId, sessionId);
    if (secondSessionId) await closeRemoteBrowserSession(secondOwnerId, secondSessionId);
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
