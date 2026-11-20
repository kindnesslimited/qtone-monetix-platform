import http from "node:http";
import net, { type AddressInfo, type Socket } from "node:net";
import { lookup } from "node:dns/promises";
import { randomBytes, timingSafeEqual } from "node:crypto";

/** A private, authenticated egress proxy pins DNS to a verified public IP.
 * Playwright route interception alone cannot prevent DNS rebinding or cover service workers.
 * HTTPS stays end-to-end encrypted: CONNECT tunnels bytes, never decrypts them.
 */
export async function createBrowserProxy(isPublic: (ip: string) => boolean) {
  const username = randomBytes(16).toString("hex"), password = randomBytes(32).toString("hex");
  const expected = Buffer.from(`Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`);
  const sockets = new Set<Socket>();
  const authorized = (req: http.IncomingMessage) => {
    const given = Buffer.from(req.headers["proxy-authorization"] ?? "");
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  const publicTarget = async (url: URL) => {
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Invalid target");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = await lookup(host, { all: true, verbatim: false });
    if (!addresses.length || addresses.some(a => !isPublic(a.address))) throw new Error("Private target");
    return addresses.find(a => a.family === 4)?.address ?? addresses[0].address;
  };
  const server = http.createServer(async (req, res) => {
    if (!authorized(req)) {
      res.writeHead(407, { "Proxy-Authenticate": 'Basic realm="Private browser"' }).end();
      return;
    }
    try {
      const url = new URL(req.url ?? "");
      const ip = await publicTarget(url);
      if (url.protocol !== "http:") throw new Error("Use CONNECT for HTTPS");
      const headers: http.OutgoingHttpHeaders = { ...req.headers, host: url.host };
      delete headers["proxy-authorization"];
      delete headers["proxy-connection"];
      const upstream = http.request({ hostname: ip, port: url.port || 80,
        path: url.pathname + url.search, method: req.method, headers }, response => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      });
      upstream.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.on("aborted", () => upstream.destroy());
      res.on("close", () => upstream.destroy());
      req.pipe(upstream);
    } catch {
      res.writeHead(403).end();
    }
  });
  server.on("connection", socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("connect", (req, client, head) => {
    if (!authorized(req)) {
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="Private browser"\r\n\r\n');
      return;
    }
    void (async () => {
      const url = new URL(`https://${req.url}`);
      if (!/^(?:\[[a-f0-9:]+\]|[^/@?#:\s]+):\d{1,5}$/i.test(req.url ?? "") || url.pathname !== "/") throw new Error("Invalid CONNECT");
      const ip = await publicTarget(url);
      if (client.destroyed) return;
      const upstream = net.connect({ host: ip, port: Number(url.port || 443) });
      sockets.add(upstream);
      upstream.setTimeout(15_000, () => upstream.destroy());
      upstream.once("connect", () => {
        upstream.setTimeout(0);
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on("error", () => client.destroy());
      upstream.on("close", () => { sockets.delete(upstream); client.destroy(); });
      client.on("error", () => upstream.destroy());
      client.on("close", () => upstream.destroy());
    })().catch(() => { if (!client.destroyed) client.end("HTTP/1.1 403 Forbidden\r\n\r\n"); });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  return {
    settings: { server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, username, password, bypass: "<-loopback>" },
    close: () => { for (const socket of sockets) socket.destroy(); server.close(); },
  };
}
