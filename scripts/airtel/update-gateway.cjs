const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("../../node_modules/.pnpm/ssh2@1.17.0/node_modules/ssh2");

const root = path.resolve(__dirname);
const source = fs.readFileSync(path.join(root, "gateway.py")).toString("base64");
const expected = Buffer.from("kS+1xlgUSgjO73MlNUW4nYcmK19siF8R5B8Pk/Cw1n8", "base64").toString("hex");
const script = `set -euo pipefail
code=/opt/airtel-name-gateway/gateway.py
test -f "$code"
test -f /etc/airtel-name-gateway.env
systemctl is-active --quiet airtel-name-gateway
backup="$(mktemp /tmp/airtel-gateway.XXXXXX)"
cp "$code" "$backup"
updated=0
rollback() {
  result=$?
  if [[ "$result" -ne 0 && "$updated" -eq 0 ]]; then
    cp "$backup" "$code"
    chown root:root "$code"
    chmod 0644 "$code"
    systemctl restart airtel-name-gateway || true
  fi
  rm -f "$backup"
}
trap rollback EXIT
printf '%s' '${source}' | base64 -d > "$code"
chown root:root "$code"
chmod 0644 "$code"
systemctl restart airtel-name-gateway
for _ in $(seq 1 20); do
  if curl --silent --fail --max-time 2 http://127.0.0.1:8121/health >/dev/null; then break; fi
  sleep 0.5
done
auth_result="$(curl --silent --show-error --max-time 5 --output /dev/null --write-out '%{http_code} %{content_type}' -X POST http://127.0.0.1:8121/verify -H 'Content-Type: application/json' -d '{}')"
test "$auth_result" = "401 application/json; charset=utf-8"
route_result="$(curl --silent --show-error --insecure --max-time 10 --output /dev/null --write-out '%{http_code} %{content_type}' --noproxy '*' --connect-to 185.198.244.241:8443:127.0.0.1:8443 -X POST https://185.198.244.241:8443/verify -H 'Content-Type: application/json' -d '{}')"
test "$route_result" = "401 application/json; charset=utf-8"
updated=1
trap - EXIT
rm -f "$backup"
systemctl is-active nginx icecast2 radio-gateway@8100 airtel-name-gateway
echo "Airtel gateway updated; authenticated route checks passed"
`;

const client = new Client();
client.on("ready", () => client.exec("bash -s", (error, channel) => {
  if (error) {
    console.error("Remote Airtel gateway update could not start");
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
