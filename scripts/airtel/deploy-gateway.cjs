const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("../../node_modules/.pnpm/ssh2@1.17.0/node_modules/ssh2");

const token = process.env.AIRTEL_EGRESS_GATEWAY_TOKEN;
if (!token || token.length < 32) {
  console.error("AIRTEL_EGRESS_GATEWAY_TOKEN must be configured with at least 32 characters");
  process.exit(1);
}

const root = path.resolve(__dirname);
const source = fs.readFileSync(path.join(root, "gateway.py")).toString("base64");
const tokenBase64 = Buffer.from(token, "utf8").toString("base64");
const script = fs.readFileSync(path.join(root, "install-gateway.sh"), "utf8")
  .replaceAll("{{GATEWAY_SOURCE_BASE64}}", source)
  .replaceAll("{{GATEWAY_TOKEN_BASE64}}", tokenBase64);
const expected = Buffer.from("kS+1xlgUSgjO73MlNUW4nYcmK19siF8R5B8Pk/Cw1n8", "base64").toString("hex");
const client = new Client();

client.on("ready", () => client.exec("bash -s", (error, channel) => {
  if (error) {
    console.error("Remote Airtel gateway installation could not start");
    client.end();
    process.exit(1);
    return;
  }
  channel.on("data", data => process.stdout.write(data));
  channel.stderr.on("data", data => process.stderr.write(data));
  channel.on("close", code => {
    process.exitCode = code ?? 1;
    client.end();
  });
  channel.end(script);
})).on("error", () => {
  console.error("Pinned SSH connection to the radio VPS failed");
  process.exit(1);
});

client.connect({
  host: "185.198.244.241",
  port: 22,
  username: "root",
  password: process.env.VPS_SSH_PASSWORD,
  hostHash: "sha256",
  hostVerifier: hash => hash === expected,
  readyTimeout: 15000,
});
