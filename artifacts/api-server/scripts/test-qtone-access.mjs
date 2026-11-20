import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const output = new URL("../node_modules/.cache/qtone-access-test.cjs", import.meta.url);
await mkdir(new URL("./", output), { recursive: true });
await build({
  entryPoints: [new URL("../tests/qtone-access.test.ts", import.meta.url).pathname],
  outfile: output.pathname,
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["pg-native", "@google-cloud/*", "@grpc/*", "protobufjs"],
  logLevel: "warning",
});
const result = spawnSync(process.execPath, [output.pathname, ...process.argv.slice(2)], { stdio: "inherit" });
process.exitCode = result.status ?? 1;
