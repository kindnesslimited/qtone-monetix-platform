// Operator-only runner; never disable this owner-verified host-key pin.
const fs = require("node:fs");
const { Client } = require("../../node_modules/.pnpm/ssh2@1.17.0/node_modules/ssh2");
const client = new Client();
const expected = Buffer.from("kS+1xlgUSgjO73MlNUW4nYcmK19siF8R5B8Pk/Cw1n8", "base64").toString("hex");
const script = fs.readFileSync(process.argv[2], "utf8").replace("{{GATEWAY_BASE64}}",
  fs.readFileSync("scripts/radio/gateway.py").toString("base64"));
client.on("ready", () => client.exec("bash -s", (err, channel) => {
  if (err) { console.error("Remote command could not start"); client.end(); process.exitCode = 1; return; }
  channel.on("data", d => process.stdout.write(d));
  channel.stderr.on("data", d => process.stderr.write(d));
  channel.on("close", code => { process.exitCode = code ?? 1; client.end(); });
  channel.end(script);
})).on("error", () => { console.error("Pinned SSH connection failed"); process.exitCode = 1; });
client.connect({host:"185.198.244.241",port:22,username:"root",
  password:process.env.VPS_SSH_PASSWORD,hostHash:"sha256",hostVerifier:h=>h===expected,readyTimeout:15000});
