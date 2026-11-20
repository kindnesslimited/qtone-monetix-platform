import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import {
  prepareRemoteBrowserSession, getRemoteBrowserViewerHtml,
  handleRemoteBrowserWebSocketUpgrade, closeAllRemoteBrowserSessions, remoteBrowserViewerCookieName,
} from "./remote-browser-replit";

if (process.env.BROWSER_ROUTING_TEST_WORKER === "1") {
  const server = createServer();
  server.on("upgrade", (req, socket, head) => {
    void handleRemoteBrowserWebSocketUpgrade(req, socket, head).catch(() => socket.destroy());
  });
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address !== "string") process.send?.({ port: address.port });
  });
  process.on("message", (message: any) => {
    if (message.type === "html") {
      void getRemoteBrowserViewerHtml(message.sessionId, message.cookie, message.ownerId, message.origin)
        .then(html => process.send?.({ html }));
    }
    if (message.type === "stop") {
      void closeAllRemoteBrowserSessions().finally(() => server.close(() => process.exit(0)));
    }
  });
} else {
  test("launch, viewer HTML and live Chromium work on three separate API processes", {
    skip: process.env.RUN_BROWSER_INTEGRATION !== "1", timeout: 150_000,
  }, async () => {
    const children: ChildProcess[] = [];
    const worker = async () => {
      const child = fork(fileURLToPath(import.meta.url), [], {
        env: { ...process.env, BROWSER_ROUTING_TEST_WORKER: "1" },
        execArgv: process.execArgv.filter(arg => !arg.startsWith("--test")),
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      children.push(child);
      const [ready] = await once(child, "message") as [{ port: number }];
      return { child, port: ready.port };
    };
    let viewer: WebSocket | undefined;
    try {
      const origin = "http://127.0.0.1", ownerId = `routing-test-${randomUUID()}`;
      // Process A authorizes; no browser or local session exists yet.
      const prepared = await prepareRemoteBrowserSession(ownerId, "https://example.org/", { width: 390, height: 700, mobile: true }, origin, "qtone");
      const cookie = `${remoteBrowserViewerCookieName(prepared.session.sessionId)}=${prepared.viewerToken}`;
      const htmlWorker = await worker(), socketWorker = await worker();
      // Process B renders the viewer, without seeing A's local maps.
      htmlWorker.child.send({ type: "html", sessionId: prepared.session.sessionId, cookie, ownerId, origin });
      const [result] = await once(htmlWorker.child, "message") as [{ html: string }];
      assert.ok(result.html?.includes("Live Chromium video"));
      const ticket = result.html.match(/ticket="([A-Za-z0-9_.-]+)"/)?.[1];
      assert.ok(ticket);
      // Process C must start and stream the browser after accepting the socket.
      viewer = new WebSocket(`ws://127.0.0.1:${socketWorker.port}/api/qtone/social-browser/sessions/${prepared.session.sessionId}/ws`,
        ["qtone-video", ticket], { headers: { Origin: origin, Cookie: cookie } });
      let received = 0, sawExample = false;
      const streamed = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Cross-process Chromium video did not arrive")), 60_000);
        viewer!.on("message", (raw, binary) => {
          if (binary) received += Buffer.isBuffer(raw) ? raw.length : raw instanceof ArrayBuffer ? raw.byteLength : Buffer.concat(raw).length;
          else {
            const data = JSON.parse(raw.toString());
            if (data.type === "session-failed") { clearTimeout(timer); reject(new Error(data.message)); }
            if (data.type === "state" && data.url?.startsWith("https://example.org")) sawExample = true;
          }
          if (received > 1000 && sawExample) { clearTimeout(timer); resolve(); }
        });
        viewer!.once("error", error => { clearTimeout(timer); reject(error); });
      });
      await once(viewer, "open");
      viewer.send(JSON.stringify({ type: "stream", width: 390, height: 700, pixelRatio: 2, mimeTypes: ["video/webm;codecs=vp8,opus"] }));
      await streamed;
      assert.ok(received > 1000);
      viewer.close(1000, "Test complete");
      await once(viewer, "close");
    } finally {
      if (viewer && viewer.readyState !== WebSocket.CLOSED) viewer.terminate();
      await Promise.all(children.map(child => new Promise<void>(resolve => {
        if (child.exitCode !== null) { resolve(); return; }
        const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 15_000);
        child.once("exit", () => { clearTimeout(timer); resolve(); });
        child.send({ type: "stop" });
      })));
    }
  });
}
